import {incidentDraft,transitionIncident} from './incidents.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
export const adminMigration=readFileSync(new URL('./migration.sql',import.meta.url),'utf8');
export const adminSections=['overview','customers','registries','subscriptions','operations','audit','incidents','staff'];
const kinds=new Set(['providers','models','mcp','tools','skills','templates']);
const secret=/password|secret|token|authorization|credential|api.?key|cookie|private.?key/i;
export function redact(value){if(Array.isArray(value))return value.map(redact);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,secret.test(k)?'[REDACTED]':redact(v)]));return value;}
function validateBody(value){if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Object body required');const walk=(v)=>{for(const [k,x]of Object.entries(v)){if(secret.test(k)&&!k.endsWith('VaultRef'))throw Error('Use vault references; inline secrets forbidden');if(x&&typeof x==='object')walk(x);}};walk(value);if(JSON.stringify(value).length>65536)throw Error('Body too large');return value;}
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
/** db must be a dedicated connection or implement transaction(work). No customer principal is accepted. */
export function createAdminHandler({db,resolveAdminPrincipal,now=()=>new Date(),diagnosticsLookup=async()=>({}),customerLookup,operationsLookup,telemetryLookup,billingChangeRequestLookup,subscriptionLookup=async()=>[],verifyEvidence=async()=>false,runtimeControl=async()=>({applied:false,reason:'Runtime adapter unavailable'})}){
 if(!db?.query||typeof resolveAdminPrincipal!=='function')throw Error('Admin DB and separate resolver required');
 const transaction=async work=>{if(db.transaction)return db.transaction(work);await db.query('BEGIN');try{const r=await work(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}};
 return async function handle(request){
  try{
   const url=new URL(request.url);let path=url.pathname.replace(/^\/api\/v1\/admin\/?/,'').split('/').filter(Boolean);if(!url.pathname.startsWith('/api/v1/admin'))return json({error:'Not found'},404);
   const p=await resolveAdminPrincipal(request);if(!p?.userId||p.audience!=='botsteam-super-admin')return json({error:'Separate admin authentication required'},401);
   const g=(await db.query("SELECT permissions FROM botsteam_admin.grants WHERE user_id=$1 AND audience='botsteam-super-admin' AND active=true",[p.userId])).rows[0];if(!g)return json({error:'Current admin grant required'},403);
   const permissions=g.permissions;const can=x=>Array.isArray(permissions)&&(permissions.includes(x)||permissions.includes('*'));if(path[0]==='session'&&request.method==='GET')return json({userId:p.userId,audience:p.audience,allowedActions:permissions,mfaRequired:p.mfaRequired===true,mfaFresh:p.mfaFresh===true});const [section='overview',arg,action]=path;const write=request.method!=='GET';if(!adminSections.includes(section)||!can(`${section}:${write?'write':'read'}`))return json({error:'Permission denied'},403);
   if(write&&request.headers.get('content-type')?.split(';')[0]!=='application/json')return json({error:'JSON required'},415);
   if(section==='overview'&&!write){const counts=await db.query('SELECT section,state,count(*)::integer AS count FROM botsteam_admin.resources GROUP BY section,state');return json({sections:adminSections,counts:counts.rows,allowedActions:permissions});}
   if(section==='audit'){if(write)return json({error:'Audit is append only'},405);const q=(url.searchParams.get('q')||'').slice(0,120);return json({items:redact((await db.query('SELECT * FROM botsteam_admin.audit WHERE actor ILIKE $1 OR resource_id ILIKE $1 ORDER BY created_at DESC LIMIT 100',[`%${q}%`])).rows)});}
   if(section==='subscriptions'&&arg==='change-requests'&&!action&&!write){
    if(!can('subscriptions:change-requests:read'))return json({error:'Scoped billing review permission required'},403);
    const values=url.searchParams.getAll('organizationId');if(values.length!==1||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(values[0])||[...url.searchParams.keys()].some(k=>k!=='organizationId'))return json({error:'Exact organization required'},422);
    if(typeof billingChangeRequestLookup!=='function')return json({error:'Billing review reader unavailable'},503);
    try{return json(await billingChangeRequestLookup({admin:{...p,permissions},organizationId:values[0]}));}catch(e){return json({error:e.code??'Billing review unavailable'},e.status??503);}
   }
   if(section==='subscriptions'&&!write)return json({items:redact(await subscriptionLookup({admin:{...p,permissions}})),paymentWritesEnabled:false});
   if(section==='customers'&&!arg&&!write&&customerLookup)return json({items:redact(await customerLookup({admin:{...p,permissions}})),allowedActions:permissions});
   if(section==='operations'&&arg==='telemetry'&&!action&&!write){
    if(!can('operations:telemetry:read'))return json({error:'Telemetry permission required'},403);
    if(typeof telemetryLookup!=='function')return json({error:'Telemetry reader unavailable'},503);
    const organizationId=url.searchParams.get('organizationId');
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(organizationId??''))return json({error:'Organization required'},422);
    for(const key of url.searchParams.keys())if(!['organizationId','from','to','limit'].includes(key)||url.searchParams.getAll(key).length!==1)return json({error:'Invalid telemetry query'},422);
    const query={organizationId,admin:{...p,permissions}};
    for(const key of ['from','to'])if(url.searchParams.has(key))query[key]=url.searchParams.get(key);
    if(url.searchParams.has('limit'))query.limit=Number(url.searchParams.get('limit'));
    return json({telemetry:await telemetryLookup(query)});
   }
   if(section==='operations'&&!arg&&!write&&operationsLookup)return json({items:redact((await db.query("SELECT * FROM botsteam_admin.resources WHERE section='operations' ORDER BY updated_at DESC LIMIT 100")).rows),queues:redact(await operationsLookup({admin:{...p,permissions}})),allowedActions:permissions});
   if(section==='customers'&&arg==='diagnostics'&&!write){const customerId=url.searchParams.get('customerId');if(!customerId||!can('customers:support'))return json({error:'Scoped support permission required'},403);const grant=(await db.query("SELECT body FROM botsteam_admin.resources WHERE section='support-grants' AND id=$1 AND state='active'",[`${p.userId}:${customerId}`])).rows[0]?.body;if(!grant||Date.parse(grant.expiresAt)<=now().getTime())return json({error:'Active customer-scoped support grant required'},403);return json({customerId,diagnostics:redact(await diagnosticsLookup({customerId,grant})),impersonation:false});}
   const registry=section==='registries';if(registry&&!kinds.has(arg))return json({error:'Unknown registry'},404);const store=registry?`registry:${arg}`:section;const id=registry?path[2]:arg;const op=registry?path[3]:action;
   if(!write){const rows=id?await db.query('SELECT * FROM botsteam_admin.resources WHERE section=$1 AND id=$2',[store,id]):await db.query('SELECT * FROM botsteam_admin.resources WHERE section=$1 ORDER BY updated_at DESC LIMIT 100',[store]);return json({items:redact(rows.rows),allowedActions:permissions});}
   if(!['POST','PUT'].includes(request.method))return json({error:'Method not allowed'},405);
   let body=validateBody(await request.json());if(section==='incidents'&&!id)body=incidentDraft(body);if(body.productionEnabled===true||body.production===true)return json({error:'Production enablement is outside non-production scope'},403);
   return await transaction(async c=>{
    if(section==='incidents'){const fresh=(await c.query("SELECT permissions FROM botsteam_admin.grants WHERE user_id=$1 AND audience='botsteam-super-admin' AND active=true FOR SHARE",[p.userId])).rows[0];if(!fresh||JSON.stringify(fresh.permissions)!==JSON.stringify(permissions))return json({error:'Current incident grant required'},403);}
    const audit=async(action,resourceId,details)=>c.query('INSERT INTO botsteam_admin.audit(id,actor,action,section,resource_id,details) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),p.userId,action,store,resourceId,JSON.stringify(redact(details))]);
    if(section==='customers'&&op==='support-grants'){if(!can('customers:support')||typeof body.userId!=='string'||!Number.isFinite(Date.parse(body.expiresAt))||Date.parse(body.expiresAt)<=now().getTime()||Date.parse(body.expiresAt)>now().getTime()+3600000)return json({error:'Scoped support grant requires user and expiry within one hour'},422);const rid=`${body.userId}:${id}`;await c.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by) VALUES('support-grants',$1,'active',$2,$3) ON CONFLICT(section,id) DO UPDATE SET state='active',body=EXCLUDED.body,version=botsteam_admin.resources.version+1",[rid,JSON.stringify({customerId:id,expiresAt:body.expiresAt,reason:body.reason}),p.userId]);await audit('support-grant',id,{userId:body.userId,expiresAt:body.expiresAt});return json({id:rid,expiresAt:body.expiresAt});}
    if(!id){const rid=body.id||randomUUID();if(typeof rid!=='string'||rid.length>160)throw Error('Invalid id');if(registry&&!body.version)throw Error('Release version required');const state=registry?'draft':section==='incidents'?'open':section==='operations'?'queued':'active';await c.query('INSERT INTO botsteam_admin.resources(section,id,state,body,created_by) VALUES($1,$2,$3,$4,$5)',[store,rid,state,JSON.stringify(body),p.userId]);await audit('create',rid,body);return json({id:rid,state,version:1},201);}
    const current=(await c.query('SELECT * FROM botsteam_admin.resources WHERE section=$1 AND id=$2 FOR UPDATE',[store,id])).rows[0];if(!current)return json({error:'Not found'},404);
    if(body.expectedVersion!==current.version)return json({error:'Version conflict',version:current.version},409);
    let state=current.state;let next=current.body;let reviewer=current.reviewer;
    if(registry){const transitions={review:['draft','review'],validate:['review','validated'],publish:['validated','published'],revoke:['published','revoked']};if(!op){if(state!=='draft')return json({error:'Release immutable; create a new release version'},409);next=body;}else{const t=transitions[op];if(!t||t[0]!==state)return json({error:'Invalid release transition'},409);if(['validate','publish'].includes(op)){if(p.userId===current.created_by||!can('registries:review'))return json({error:'Independent reviewer required'},403);if(!Array.isArray(body.evidence)||!body.evidence.length||body.evidence.some(e=>!e.id))return json({error:'Verified evidence records required'},422);if(await verifyEvidence({kind:arg,id,release:current.body,evidence:body.evidence,actor:p,action:op})!==true)return json({error:'Evidence not independently verified'},422);reviewer=p.userId;next={...next,evidence:body.evidence};}state=t[1];}}
    else if(section==='incidents'){const result=await transitionIncident({current,body,op,actor:p,can,verifyEvidence,runtimeControl,client:c,now});if(result.error)return json({error:result.error},result.status);({state,next,reviewer}=result);}
    else if(section==='operations'){if(!['contain','cancel','resume'].includes(op))return json({error:'Unknown operation'},400);if(op==='resume'&&(p.userId===current.created_by||!can('operations:review')||!body.evidence))return json({error:'Independent recovery review required'},403);if(op==='resume'&&await verifyEvidence({kind:'operations',id,release:current.body,evidence:body.evidence,actor:p,action:op})!==true)return json({error:'Recovery evidence not verified'},422);const result=await runtimeControl({id,action:op,admin:p,body,client:c});if(!result.applied)return json({error:'Runtime action unavailable',result:redact(result)},503);state=op==='resume'?'active':op==='cancel'?'cancelled':'contained';next={...next,lastResult:redact(result)};}
    else {if(!['suspend','close','enable'].includes(op))return json({error:'Use lifecycle action'},400);if(op==='enable'&&(p.userId===current.created_by||!can(`${section}:review`)||!body.evidence))return json({error:'Independent enable review required'},403);state=op==='enable'?'active':op==='close'?'closed':'suspended';}
    await c.query('UPDATE botsteam_admin.resources SET state=$3,body=$4,reviewer=$5,version=version+1,updated_at=$6 WHERE section=$1 AND id=$2',[store,id,state,JSON.stringify(next),reviewer,now()]);await audit(op||'update',id,{from:current.state,to:state,version:current.version+1});return json({id,state,version:current.version+1});
   });
  }catch(e){if(e.status===503)return json({error:'Runtime containment action unavailable'},503);return json({error:['Object body required','Use vault references; inline secrets forbidden','Body too large','Invalid id','Release version required','Invalid incident draft','Invalid incident communication draft'].includes(e.message)?e.message:'Admin request failed'},400);}
 };
}

export * from './auth.mjs';
export * from './controls.mjs';
