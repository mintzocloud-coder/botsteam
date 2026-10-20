import {randomUUID,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const platformMigration=readFileSync(new URL('./migration.sql',import.meta.url),'utf8');
export const platformAccountMigration=readFileSync(new URL('./002_account.sql',import.meta.url),'utf8');
const fail=(status,code)=>{throw Object.assign(new Error(code),{status,code});};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const text=(x,max)=>{if(typeof x!=='string'||!x.trim()||x.length>max)fail(400,'invalid_input');return x.trim();};
const roles=['owner','admin','member','billing','viewer'];
const digest=x=>createHash('sha256').update(x).digest('hex');
// Server columns are authoritative even if historical JSON contains conflicting keys.
const cleanNotification=r=>({...r.body,id:r.id,revision:r.revision,created_at:r.created_at,read_at:r.body.read_at??null});
const cleanInvite=r=>({id:r.id,revision:r.revision,email:r.body.email,role:r.body.role,expires_at:r.body.expires_at,status:r.body.status});
/** Official Better Auth calls run only after platform connections are released. */
export function createAccountSessionHandler({db,resolvePrincipal,now=()=>new Date(),auth,allowedOrigins=[]}){
 if(!db||typeof resolvePrincipal!=='function')throw Error('Platform dependencies required');
 return async request=>{
  const request_id=randomUUID();
  const envelope=(data,error,status=200)=>Response.json({data,error,request_id,entity_revision:null,observed_at:now().toISOString(),evidence_refs:[]},{status});
  try{
   const url=new URL(request.url),path=url.pathname.replace(/\/$/,''),method=request.method;
   if(!(path==='/api/v1/account/sessions'&&method==='GET')&&!( /^\/api\/v1\/account\/sessions\/[^/]+$/.test(path)&&method==='DELETE'))fail(404,'not_found');
   const p=await resolvePrincipal(request);if(!p||!uuid(p.user_id)||!uuid(p.organization_id))fail(401,'unauthenticated');
   if(method==='DELETE'){const origin=request.headers.get('origin');if(origin&&origin!==url.origin&&!allowedOrigins.includes(origin))fail(403,'origin_denied');}
   if(!auth?.api?.listSessions||(method==='DELETE'&&!auth?.api?.revokeSession))fail(503,'session_service_unavailable');
   const scoped=async action=>{
    const c=db.connect?await db.connect():db;let transaction=false;
    try{
     await c.query('BEGIN');transaction=true;
     await c.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
     await c.query('SELECT id FROM botsteam.organizations WHERE id=$1 FOR UPDATE',[p.organization_id]);
     const member=(await c.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,p.user_id])).rows[0];if(!member)fail(403,'membership_denied');
     if(action)await action(c);
     await c.query('COMMIT');transaction=false;
    }catch(e){if(transaction)await c.query('ROLLBACK');throw e;}finally{if(c.release)c.release();}
   };
   await scoped();
   // listSessions authenticates the request cookie; bind its rows to the freshly resolved principal too.
   const sessions=(await auth.api.listSessions({headers:request.headers})).filter(s=>s.userId===p.user_id);
   if(method==='GET')return envelope(sessions.map(s=>({id:s.id,created_at:s.createdAt,expires_at:s.expiresAt})),null);
   const session=sessions.find(s=>s.id===path.split('/').at(-1));if(!session)fail(404,'session_unavailable');
   if(typeof session.token!=='string'||!session.token)fail(503,'session_service_unavailable');
   await auth.api.revokeSession({headers:request.headers,body:{token:session.token}});
   // Audit references are UUIDs; Better Auth session IDs may be arbitrary strings.
   const hash=digest('platform.session:'+session.id);
   const resourceId=uuid(session.id)?session.id:`${hash.slice(0,8)}-${hash.slice(8,12)}-${hash.slice(12,16)}-${hash.slice(16,20)}-${hash.slice(20,32)}`;
   await scoped(async c=>{
    await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),p.organization_id,p.user_id,'platform.session.revoked',resourceId,1]);
    await c.query('INSERT INTO botsteam.outbox(id,organization_id,event_type,payload,created_by) VALUES($1,$2,$3,$4,$5)',[randomUUID(),p.organization_id,'platform.session.revoked',JSON.stringify({resource_id:resourceId,revision:1}),p.user_id]);
   });
   return envelope({revoked:true},null);
  }catch(e){return envelope(null,{code:e.code&&e.status?e.code:'internal_error'},e.status??500);}
 };
}

/** Server-owned sources; only label metadata is selected, with source ACLs in SQL. */
export async function searchPersistedPlatformSources(c,p,q){
 const tables=(await c.query("SELECT to_regclass('public.bt_tasks') AS tasks,to_regclass('public.bt_workspace_threads') AS threads,to_regclass('commerce.workspace_record') AS products")).rows[0];
 const results=[];
 if(tables.tasks&&p.product_rights?.includes('ai-staff'))results.push(...(await c.query("SELECT id,'task' AS kind,left(objective,200) AS label,revision FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND position(lower($3) in lower(objective))>0 ORDER BY created_at DESC,id LIMIT 30",[p.organization_id,p.user_id,q])).rows);
 if(tables.threads&&p.product_rights?.includes('ai-staff'))results.push(...(await c.query("SELECT id,'thread' AS kind,left(title,200) AS label,revision FROM bt_workspace_threads WHERE organization_id=$1 AND actor_id=$2 AND position(lower($3) in lower(title))>0 ORDER BY created_at DESC,id LIMIT 30",[p.organization_id,p.user_id,q])).rows);
 if(tables.products&&p.scopes?.includes('commerce:read')){
  await c.query("SELECT set_config('app.tenant_id',$1,true)",[p.organization_id]);
  results.push(...(await c.query("SELECT id,'product' AS kind,left(payload->'fields'->>'title',200) AS label,revision FROM commerce.workspace_record WHERE tenant_id=$1 AND kind='product' AND jsonb_typeof(payload->'fields'->'title')='string' AND position(lower($2) in lower(payload->'fields'->>'title'))>0 ORDER BY created_at DESC,id LIMIT 30",[p.organization_id,q])).rows);
 }
 return results;
}

/** resolvePrincipal must authenticate server-side. db must offer connect() or a dedicated query connection. */
export function createPlatformHandler({db,resolvePrincipal,now=()=>new Date(),auth,allowedOrigins=[]}){
 if(!db||typeof resolvePrincipal!=='function')throw Error('Platform dependencies required');
 const accountSessions=createAccountSessionHandler({db,resolvePrincipal,now,auth,allowedOrigins});
 return async request=>{
  const route=new URL(request.url).pathname.replace(/\/$/,'');
  if((route==='/api/v1/account/sessions'&&request.method==='GET')||(/^\/api\/v1\/account\/sessions\/[^/]+$/.test(route)&&request.method==='DELETE'))return accountSessions(request);
  const request_id=randomUUID();let c,transaction=false;
  const envelope=(data,error,status=200,revision=null)=>Response.json({data,error,request_id,entity_revision:revision,observed_at:now().toISOString(),evidence_refs:[]},{status});
  try{
   const url=new URL(request.url),path=url.pathname.replace(/\/$/,''),method=request.method;
   if(!path.startsWith('/api/v1/'))return envelope(null,{code:'not_found'},404);
   const p=await resolvePrincipal(request);if(!p||!uuid(p.user_id)||!uuid(p.organization_id))fail(401,'unauthenticated');
   if(!['GET','HEAD'].includes(method)){const origin=request.headers.get('origin');if(origin&&origin!==url.origin&&!allowedOrigins.includes(origin))fail(403,'origin_denied');}
   c=db.connect?await db.connect():db;await c.query('BEGIN');transaction=true;
   await c.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
   // Serialize membership mutations and authority checks to prevent last-owner races.
   await c.query('SELECT id FROM botsteam.organizations WHERE id=$1 FOR UPDATE',[p.organization_id]);
   const membership=(await c.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,p.user_id])).rows[0];if(!membership&&!(/^\/api\/v1\/team\/invites\/[^/]+$/.test(path)&&method==='POST'))fail(403,'membership_denied');
   const admin=()=>{if(!['owner','admin'].includes(membership?.role))fail(403,'role_denied');};
   let body={};if(!['GET','HEAD'].includes(method)){const raw=await request.text();if(raw.length>65536)fail(413,'body_too_large');try{body=JSON.parse(raw||'{}');}catch{fail(400,'invalid_json');}if(!body||Array.isArray(body)||typeof body!=='object')fail(400,'invalid_input');}
   const records=async(kind)=> (await c.query('SELECT id,body,revision,created_at FROM botsteam.platform_records WHERE organization_id=$1 AND kind=$2 ORDER BY created_at,id',[p.organization_id,kind])).rows;
   const audit=async(action,id,revision)=>{await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),p.organization_id,p.user_id,action,id,revision]);await c.query('INSERT INTO botsteam.outbox(id,organization_id,event_type,payload,created_by) VALUES($1,$2,$3,$4,$5)',[randomUUID(),p.organization_id,action,JSON.stringify({resource_id:id,revision}),p.user_id]);};
   const insert=async(kind,value)=>{const id=randomUUID();await c.query('INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,$3,$4,$5)',[id,p.organization_id,kind,JSON.stringify(value),p.user_id]);await audit(`platform.${kind}.created`,id,1);return {id,revision:1,...value};};
   const update=async(row,value)=>{if(body.revision!==row.revision)fail(409,'revision_conflict');await c.query('UPDATE botsteam.platform_records SET body=$3,revision=revision+1 WHERE organization_id=$1 AND id=$2',[p.organization_id,row.id,JSON.stringify(value)]);await audit('platform.updated',row.id,row.revision+1);return {id:row.id,revision:row.revision+1,...value};};
   let data,revision=null;
   if(path==='/api/v1/team'&&method==='GET'){admin();data={members:(await c.query('SELECT id,user_id,role,active,revision FROM botsteam.memberships WHERE organization_id=$1 ORDER BY created_at,id',[p.organization_id])).rows,invites:(await records('invite')).map(cleanInvite)};}
   else if(path==='/api/v1/team'&&method==='POST'){admin();const email=text(body.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!roles.includes(body.role)||body.role==='owner')fail(400,'invalid_invite');const nonce=randomBytes(32).toString('base64url');const r=await insert('invite',{email,role:body.role,nonce_hash:digest(nonce),status:'pending',expires_at:new Date(now().getTime()+86400000).toISOString()});data={...cleanInvite({id:r.id,revision:r.revision,body:r}),nonce};}
   else if(/^\/api\/v1\/team\/invites\/[^/]+$/.test(path)&&method==='POST'){const id=path.split('/').at(-1);const r=(await records('invite')).find(r=>r.id===id);if(!r||r.body.status!=='pending'||Date.parse(r.body.expires_at)<=now().getTime())fail(404,'invite_unavailable');if(p.email_verified!==true||typeof p.email!=='string'||p.email.toLowerCase()!==r.body.email)fail(403,'invite_identity_denied');const hash=digest(text(body.nonce,100));if(!timingSafeEqual(Buffer.from(hash),Buffer.from(r.body.nonce_hash)))fail(403,'invite_nonce_denied');await c.query('INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,$4,$3) ON CONFLICT(organization_id,user_id) DO UPDATE SET active=true,revision=botsteam.memberships.revision+1',[randomUUID(),p.organization_id,p.user_id,r.body.role]);body.revision=r.revision;await update(r,{...r.body,status:'accepted',nonce_hash:null});data={accepted:true};}
   else if(/^\/api\/v1\/team\/members\/[^/]+$/.test(path)&&method==='PATCH'){admin();const id=path.split('/').at(-1);const r=(await c.query('SELECT id,role,active,revision FROM botsteam.memberships WHERE organization_id=$1 AND id=$2',[p.organization_id,uuid(id)?id:null])).rows[0];if(!r)fail(404,'member_unavailable');if(Number(r.revision)!==body.revision)fail(409,'revision_conflict');const role=body.role??r.role,active=body.active??r.active;if(!roles.includes(role)||typeof active!=='boolean')fail(400,'invalid_member');if((r.role==='owner'||role==='owner')&&membership.role!=='owner')fail(403,'owner_required');if(r.role==='owner'&&r.active&&(role!=='owner'||!active)){const owners=(await c.query("SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND role='owner' AND active=true",[p.organization_id])).rows;if(owners.length<=1)fail(409,'last_owner');}data=(await c.query('UPDATE botsteam.memberships SET role=$3,active=$4,revision=revision+1 WHERE organization_id=$1 AND id=$2 RETURNING id,user_id,role,active,revision',[p.organization_id,id,role,active])).rows[0];await audit('platform.membership.updated',id,Number(data.revision));}
   else if(['/api/v1/context','/api/v1/settings'].includes(path)&&['GET','PUT'].includes(method)){const kind=path.split('/').at(-1),r=(await records(kind))[0];if(method==='GET')data=r?{id:r.id,revision:r.revision,...r.body}:{revision:0,...(kind==='context'?{profile:{},goals:[],facts:[]}:{timezone:'Asia/Kolkata',locale:'en-IN',notifications:{in_app:true,email:false}})};else{admin();let value;if(kind==='context'){if(!body.profile||typeof body.profile!=='object'||Array.isArray(body.profile)||!Array.isArray(body.goals)||!Array.isArray(body.facts))fail(400,'invalid_context');const allowed=['name','industry','description','website'];const profile={};for(const k of allowed)if(body.profile[k]!==undefined)profile[k]=text(body.profile[k],2000);value={profile,goals:body.goals.map(g=>text(g,1000)),facts:body.facts.map(f=>({id:text(f.id,100),text:text(f.text,2000),source:text(f.source,1000),confirmed:f.confirmed===true,confirmed_by:p.user_id,confirmed_at:now().toISOString()}))};if(value.facts.some(f=>!f.confirmed))fail(400,'unconfirmed_fact');for(const old of r?.body.facts??[]){const next=value.facts.find(f=>f.id===old.id);if(next&&next.text===old.text&&next.source===old.source)Object.assign(next,old);}}else{try{new Intl.DateTimeFormat('en',{timeZone:body.timezone});}catch{fail(400,'invalid_timezone');}if(!['en','hi','gu','en-IN','hi-IN','gu-IN'].includes(body.locale))fail(400,'invalid_locale');if(typeof body.notifications?.in_app!=='boolean'||typeof body.notifications?.email!=='boolean')fail(400,'invalid_preferences');value={timezone:text(body.timezone,80),locale:text(body.locale,32),notifications:{in_app:body.notifications?.in_app===true,email:body.notifications?.email===true}};}if(!r&&body.revision!==0)fail(409,'revision_conflict');data=r?await update(r,value):await insert(kind,value);}revision=data.revision;}
   else if(path==='/api/v1/team/owner-transfer'&&method==='POST'){if(membership?.role!=='owner')fail(403,'owner_required');if(!uuid(body.target_member_id))fail(400,'invalid_member');const target=(await c.query('SELECT id,user_id FROM botsteam.memberships WHERE organization_id=$1 AND id=$2 AND active=true',[p.organization_id,body.target_member_id])).rows[0];if(!target||target.user_id===p.user_id)fail(400,'invalid_target');const nonce=randomBytes(32).toString('base64url');const r=await insert('owner_transfer',{target_member_id:target.id,initiator:p.user_id,nonce_hash:digest(nonce),status:'pending',expires_at:new Date(now().getTime()+300000).toISOString()});data={id:r.id,revision:1,target_member_id:target.id,confirmation:'TRANSFER OWNERSHIP',nonce,expires_at:r.expires_at};}
   else if(/^\/api\/v1\/team\/owner-transfer\/[^/]+$/.test(path)&&method==='POST'){if(membership?.role!=='owner')fail(403,'owner_required');const r=(await records('owner_transfer')).find(r=>r.id===path.split('/').at(-1));if(!r||r.body.status!=='pending'||r.body.initiator!==p.user_id||Date.parse(r.body.expires_at)<=now().getTime())fail(409,'transfer_unavailable');if(body.confirmation!=='TRANSFER OWNERSHIP'||digest(text(body.nonce,100))!==r.body.nonce_hash)fail(403,'confirmation_denied');const target=(await c.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND id=$2 AND active=true',[p.organization_id,r.body.target_member_id])).rows[0];if(!target)fail(409,'target_unavailable');await c.query("UPDATE botsteam.memberships SET role='owner',revision=revision+1 WHERE organization_id=$1 AND id=$2",[p.organization_id,target.id]);await c.query("UPDATE botsteam.memberships SET role='admin',revision=revision+1 WHERE organization_id=$1 AND user_id=$2",[p.organization_id,p.user_id]);data=await update(r,{...r.body,status:'completed',nonce_hash:null});}
   else if(path==='/api/v1/account/data-requests'&&method==='GET')data=(await records('data_request')).filter(r=>r.body.requested_by===p.user_id).map(r=>({id:r.id,revision:r.revision,...r.body}));
   else if(path==='/api/v1/account/data-requests'&&method==='POST'){if(!['export','delete'].includes(body.kind))fail(400,'invalid_request');if(body.kind==='delete'&&body.confirmation!=='REQUEST ACCOUNT DELETION')fail(400,'confirmation_required');data=await insert('data_request',{request_kind:body.kind,requested_by:p.user_id,status:'held_for_review',execution_authorized:false});}
   else if(path==='/api/v1/support/diagnostic-grants'&&method==='POST'){admin();if(!uuid(body.case_id)||!uuid(body.support_user_id)||!Array.isArray(body.resources)||body.resources.length>20||!body.resources.every(uuid))fail(400,'invalid_grant');const cases=await records('case');if(!cases.some(r=>r.id===body.case_id))fail(404,'case_unavailable');const duration=body.duration_minutes;if(!Number.isInteger(duration)||duration<1||duration>60)fail(400,'invalid_expiry');data=await insert('diagnostic_grant',{case_id:body.case_id,support_user_id:body.support_user_id,resources:body.resources,expires_at:new Date(now().getTime()+duration*60000).toISOString(),redaction:'metadata_only',status:'active'});}
   else if(path==='/api/v1/support/diagnostic-grants'&&method==='GET'){admin();data=(await records('diagnostic_grant')).map(r=>({id:r.id,revision:r.revision,...r.body,status:Date.parse(r.body.expires_at)<=now().getTime()?'expired':r.body.status}));}
   else if(path==='/api/v1/notifications'&&method==='GET')data=(await records('notification')).filter(r=>r.body.user_id===p.user_id).map(cleanNotification);
   else if(/^\/api\/v1\/notifications\/[^/]+$/.test(path)&&method==='GET'){const r=(await records('notification')).find(r=>r.id===path.split('/').at(-1)&&r.body.user_id===p.user_id);if(!r)fail(404,'notification_unavailable');data=cleanNotification(r);}
   else if((path==='/api/v1/notifications'||/^\/api\/v1\/notifications\/[^/]+$/.test(path))&&method==='PATCH'){const id=path==='/api/v1/notifications'?body.id:path.split('/').at(-1);const r=(await records('notification')).find(r=>r.id===id&&r.body.user_id===p.user_id);if(!r)fail(404,'notification_unavailable');if(body.read!==true)fail(400,'invalid_notification');const value={...r.body,read:true,read_at:r.body.read_at??now().toISOString()};await update(r,value);data=cleanNotification({...r,revision:r.revision+1,body:value});}
   else if(path==='/api/v1/support'&&method==='GET')data=(await records('case')).map(r=>({id:r.id,revision:r.revision,...r.body}));
   else if(path==='/api/v1/support'&&method==='POST')data=await insert('case',{subject:text(body.subject,200),description:text(body.description,5000),status:'open',requested_by:p.user_id});
   else if(path==='/api/v1/search'&&method==='GET'){const q=text(url.searchParams.get('q'),200).toLowerCase();const rows=(await c.query("SELECT id,kind,body,revision FROM botsteam.platform_records WHERE organization_id=$1 AND kind IN ('case','context') ORDER BY created_at DESC LIMIT 500",[p.organization_id])).rows;const results=rows.flatMap(r=>{const label=r.kind==='case'?r.body.subject:r.body.profile?.name;return typeof label==='string'&&label.toLowerCase().includes(q)?[{id:r.id,kind:r.kind,label:label.slice(0,200),revision:r.revision}]:[];});const indexed=(await c.query("SELECT id,kind,label,revision FROM botsteam.platform_search WHERE organization_id=$1 AND $2::uuid=ANY(allowed_user_ids) AND position(lower($3) in lower(label))>0 ORDER BY id",[p.organization_id,p.user_id,q])).rows;const persisted=await searchPersistedPlatformSources(c,p,q);const combined=[...new Map([...persisted,...results,...indexed].map(r=>[`${r.kind}:${r.id}`,r])).values()];data={total:combined.length,results:combined.slice(0,30)};}
   else fail(404,'not_found');
   await c.query('COMMIT');transaction=false;return envelope(data,null,200,revision??data?.revision??null);
  }catch(e){if(transaction)await c.query('ROLLBACK');return envelope(null,{code:e.code&&e.status?e.code:'internal_error'},e.status??500);}finally{if(c?.release)c.release();}
 };
}

/** Server-only producer. Caller owns transaction and app.organization_id scope; never accepts customer text. */
export async function producePlatformNotification(c,{organizationId,userId,actorId,resourceId,now=new Date()}){
 if(![organizationId,userId,actorId,resourceId].every(uuid))throw Error('Invalid notification references');
 const member=(await c.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[organizationId,userId])).rows[0];if(!member)throw Error('Notification recipient denied');
 const settings=(await c.query("SELECT body FROM botsteam.platform_records WHERE organization_id=$1 AND kind='settings'",[organizationId])).rows[0];if(settings?.body.notifications?.in_app===false)return null;
 const id=randomUUID();await c.query("INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,'notification',$3,$4)",[id,organizationId,JSON.stringify({user_id:userId,resource_id:resourceId,message:'An update is ready',read:false,observed_at:now.toISOString()}),actorId]);
 await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,1)',[randomUUID(),organizationId,actorId,'platform.notification.created',id]);
 await c.query('INSERT INTO botsteam.outbox(id,organization_id,event_type,payload,created_by) VALUES($1,$2,$3,$4,$5)',[randomUUID(),organizationId,'platform.notification.created',JSON.stringify({resource_id:id,revision:1}),actorId]);return {id};
}
/** Trusted support adapter uses an independently authenticated support identity. Returns opaque metadata only. */
export async function readScopedDiagnosticMetadata(c,{organizationId,supportUserId,grantId,now=new Date()}){
 if(![organizationId,supportUserId,grantId].every(uuid))throw Error('Invalid diagnostic scope');
 const grant=(await c.query("SELECT body FROM botsteam.platform_records WHERE organization_id=$1 AND id=$2 AND kind='diagnostic_grant'",[organizationId,grantId])).rows[0]?.body;
 if(!grant||grant.support_user_id!==supportUserId||grant.status!=='active'||Date.parse(grant.expires_at)<=now.getTime())throw Error('Diagnostic grant denied');
 const rows=(await c.query('SELECT id,kind,revision FROM botsteam.platform_search WHERE organization_id=$1 AND id=ANY($2::uuid[])',[organizationId,grant.resources])).rows;
 await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,1)',[randomUUID(),organizationId,supportUserId,'platform.diagnostic.read',grantId]);return rows;
}
