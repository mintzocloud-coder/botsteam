import {outcomeFeedbackMigration,createOutcomeFeedbackHandler} from '../../packages/ai/outcome-feedback.mjs';
import {createVoiceStreamingHandler} from './voice-streaming.mjs';
import {createBillingChangeRequestsHandler,billingChangeRequestsMigration} from '../../packages/billing/index.mjs';
import {createTaskControlsHandler,taskControlsMigration} from '../../packages/ai/task-controls.mjs';
import {createVoiceAudioStore} from '../../packages/ai/voice-audio.mjs';
import {observabilityMigration} from '../../packages/observability/index.mjs';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {assertPrincipal} from '../../packages/contracts/index.mjs';
import {createPersonalDataControl,dataControlMigration} from '../../packages/platform/data-control.mjs';
import {createPlatformHandler,platformMigration,platformAccountMigration} from '../../packages/platform/index.mjs';
import {oauthGrantMigration} from '../../packages/integration-control/oauth.mjs';
import {createIntegrationHandler,integrationMigration,createConnectionLifecycle,connectionLifecycleMigration} from '../../packages/integration-control/index.mjs';
import {createStaffManagementHandler,workforceMigration} from '../../packages/ai/staff-management.mjs';
import {createBillingHandler,billingLifecycleMigration} from '../../packages/billing/lifecycle.mjs';
import {connectionSlotsMigration} from '../../packages/integration-control/slots.mjs';
import {createStaffHandler,staffMigration,memoryVersioningMigration} from '../../packages/ai/workspace.mjs';
import {createVoiceHandler,voiceMigration} from '../../packages/ai/voice.mjs';
import {briefMigration} from '../../packages/ai/brief.mjs';
import {createCommerceHandler,workspaceMigration} from '../../packages/commerce/src/workspace.js';
import {publicationQueueMigration} from '../../packages/commerce/src/publication-queue.js';
import {createControlHandler,controlMigration} from '../../packages/control/index.mjs';
import {workerApprovalsMigration} from '../../packages/control/worker-approvals.mjs';
import {BusinessRepository} from '../../packages/business/src/repository.js';
import {createBusinessService} from '../../packages/business/src/service.js';
import {transactionalDatabase} from './transaction.mjs';

/** Hash guarded migrations; changing an applied migration is an explicit error. */
export async function migrateDomains(db){
 const database=transactionalDatabase(db);
 await db.query('CREATE TABLE IF NOT EXISTS bt_domain_migrations(name text PRIMARY KEY,digest text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
 const file=async path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
 const migrations=[['trust-001',await file('packages/data/migrations/001_trust.sql')],['trust-002',await file('packages/data/migrations/002_membership_guards.sql')],['billing-001',await file('packages/billing/001_billing.sql')],['billing-002',await file('packages/billing/002_checkout.sql')],['billing-003',billingLifecycleMigration],['billing-change-requests-001',billingChangeRequestsMigration],['platform-001',platformMigration],['platform-002',platformAccountMigration],['personal-data-001',dataControlMigration],['export-retention-001',await file('packages/platform/004_export_retention.sql')],['export-materialization-001',await file('packages/platform/005_export_materialization.sql')],['integrations-001',integrationMigration],['oauth-grants-001',oauthGrantMigration],['connection-slots-001',connectionSlotsMigration],['mcp-read-metering-001',await file('packages/integration-control/005_read_metering.sql')],['connection-lifecycle-001',connectionLifecycleMigration],['staff-001',staffMigration],['memory-versioning-001',memoryVersioningMigration],['observability-001',observabilityMigration],['workforce-001',workforceMigration],['workforce-002',await file('packages/ai/002_workforce_execution.sql')],['workforce-dispatch-001',await file('packages/ai/003_workforce_dispatch.sql')],['voice-001',voiceMigration],['voice-audio-001',await file('packages/ai/voice-audio.sql')],['brief-001',briefMigration],['routine-observation-context-001',await file('packages/ai/routine-observation-context.sql')],['control-001',controlMigration],['worker-approvals-001',workerApprovalsMigration],['task-controls-001',taskControlsMigration],['outcome-feedback-001',outcomeFeedbackMigration]];
 for(const name of ['001_commerce','002_telegram','003_albums','004_album_duplicates','005_quarantine'])migrations.push(['commerce-'+name,await file('packages/commerce/migrations/'+name+'.sql')]);
 migrations.push(['commerce-workspace',workspaceMigration],['commerce-queue',publicationQueueMigration]);
 for(const [name,sql] of migrations)await database.transaction(async tx=>{
  const digest=createHash('sha256').update(sql).digest('hex');
  const row=(await tx.query('SELECT digest FROM bt_domain_migrations WHERE name=$1',[name])).rows[0];
  if(row){if(row.digest!==digest)throw Error('Applied migration changed: '+name);return;}
  const stripped=sql.replace(/^\s*(BEGIN|COMMIT);\s*$/gm,'');
  if(tx.exec)await tx.exec(stripped);else await tx.query(stripped);
  await tx.query('INSERT INTO bt_domain_migrations(name,digest) VALUES($1,$2)',[name,digest]);
 });
 await new BusinessRepository(db,()=>null).migrate();
}

/** Existing adapters may open transactions. Reuse the caller-owned transaction;
 * an error response causes the outer transaction to roll back before delivery. */
function scopedDatabase(tx){
 const query=(sql,args)=>/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i.test(sql)?Promise.resolve({rows:[]}):tx.query(sql,args);
 const scoped={query,transaction:work=>work(scoped)};
 return scoped;
}
const error=(status,code)=>Response.json({error:{code}},{status});
export function createDomainRouter({db,resolveSession,resolveInviteIdentity,auth,allowedOrigins=[],integrationRegistry=[],bindVerifiedSlot,connectionLifecycleOptions,commerceOptions={},workforceOptions={},billingOptions={},dataControlOptions={},voiceOptions={},voiceStreamingOptions,outcomeFeedbackOptions={},quoteSecret,checkoutAdapter}){
 const voiceStreaming=voiceStreamingOptions?createVoiceStreamingHandler({...voiceStreamingOptions,allowedOrigins,resolvePrincipal:async request=>{const session=await resolveSession(request);return session?{...assertPrincipal(session),session_id:session.session_id}:null;}}):null;
 const connectionLifecycle=connectionLifecycleOptions?createConnectionLifecycle({...connectionLifecycleOptions,db}):null;
 const database=transactionalDatabase(db),voicePrincipals=new WeakMap(),voiceAudio=createVoiceAudioStore({...voiceOptions.audio,db});
 const voice=createVoiceHandler({...voiceOptions,db,resolvePrincipal:async req=>voicePrincipals.get(req),authorizeAudioRef:(p,ref,opts={})=>voiceOptions.authorizeAudioRef?voiceOptions.authorizeAudioRef(p,ref,opts):voiceAudio.authorize(p,ref,{...opts,sessionId:p.voice_session_id}),transcribe:voiceOptions.transcribe?async input=>voiceOptions.transcribe({...input,audio:await voiceAudio.read(input.principal,input.audio_ref,{sessionId:input.principal.voice_session_id})}):undefined});
 return async request=>{
  const path=new URL(request.url).pathname,kind=path.split('/')[3];
  if(!path.startsWith('/api/v1/'))return error(404,'NOT_FOUND');
  if(!['GET','HEAD'].includes(request.method)&&request.headers.get('origin')&&!allowedOrigins.includes(request.headers.get('origin')))return error(403,'ORIGIN_DENIED');
  // Official auth reads the same fixture DB, so resolve before opening its transaction.
  const acceptingInvite=request.method==='POST'&&/^\/api\/v1\/team\/invites\/[a-f0-9-]{36}$/i.test(path);
  let p;try{const session=await resolveSession(request);if(session)p={...assertPrincipal(session),memberships:session.memberships,tenant_id:session.organization_id,actor_id:session.user_id};else if(acceptingInvite&&resolveInviteIdentity)p=await resolveInviteIdentity(request);if(!p)throw Error();}catch{return error(401,'UNAUTHENTICATED');}
  const registry=typeof integrationRegistry==='function'?await integrationRegistry({organizationId:p.organization_id}):integrationRegistry;
  p.scopes=['business:read','commerce:read'];
  if(['Owner','Organization Admin','Operator'].includes(p.role))p.scopes.push('business:write','commerce:write');
  if(['Owner','Organization Admin'].includes(p.role))p.scopes.push('business:pii');
  const resolvePrincipal=async()=>p;
  // Lifecycle owns two short transactions; provider/vault work must have no outer transaction.
  if(request.method==='POST'&&(kind==='connection-tests'||(kind==='connections'&&/^\/api\/v1\/connections\/[a-f0-9-]{36}\/reconnect$/i.test(path)))){
   let body;try{body=await request.clone().json();}catch{return error(400,'invalid_json');}
   if(!body||typeof body!=='object'||Array.isArray(body))return error(400,'invalid_body');
   if(kind==='connection-tests'||body.action==='refresh'){
    if(!connectionLifecycle)return error(503,'CONNECTION_LIFECYCLE_UNAVAILABLE');
    return createIntegrationHandler({db,resolvePrincipal,registry,bindVerifiedSlot,allowedReturnOrigins:allowedOrigins,connectionLifecycle})(request);
   }
  }
  if(kind==='voice'&&/^\/api\/v1\/voice\/[a-f0-9-]{36}\/stream(?:\/|$)/i.test(path))return voiceStreaming?voiceStreaming(request):error(503,'VOICE_STREAM_UNAVAILABLE');
  // Session endpoints must run outside the shared domain transaction.
  if(kind==='account'&&path.startsWith('/api/v1/account/sessions'))return createPlatformHandler({db,resolvePrincipal,auth,allowedOrigins})(request);
  // Shared service admission limits survive requests; provider I/O owns no outer transaction.
  if(kind==='voice'){
   try{
    if(!p.product_rights.includes('ai-staff'))return error(403,'AI_STAFF_REQUIRED');
    const active=await database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);return (await tx.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,p.user_id])).rows.length;});if(!active)return error(403,'MEMBERSHIP_DENIED');
    p.voice_session_id=path.split('/')[4];
    if(request.method==='POST'&&/^\/api\/v1\/voice\/[a-f0-9-]{36}\/audio$/i.test(path)){
     if(Number(request.headers.get('content-length'))>5242880)return error(413,'VOICE_AUDIO_TOO_LARGE');
     const bytes=Buffer.from(await request.arrayBuffer());return Response.json({data:await voiceAudio.upload(p,{sessionId:p.voice_session_id,revision:Number(request.headers.get('x-voice-revision')),microphoneConsent:request.headers.get('x-microphone-consent')==='true',mime:request.headers.get('content-type')?.split(';')[0],bytes,signal:request.signal})});
    }
    voicePrincipals.set(request,p);try{return await voice(request);}finally{voicePrincipals.delete(request);}
   }catch(e){return error(e.status??500,e.code??'VOICE_REQUEST_FAILED');}
  }
  // Export processing owns durable preparation/ready transactions across storage I/O.
  if(kind==='account'&&request.method==='POST'&&/^\/api\/v1\/account\/(data-requests\/[a-f0-9-]{36}\/materialize|exports\/[a-f0-9-]{36}\/download)$/i.test(path)){
   p.scopes.push('account:data:export','account:data:download');
   try{
   if(request.method==='POST'&&/^\/api\/v1\/account\/data-requests\/[a-f0-9-]{36}\/materialize$/i.test(path)){const body=await request.json();const result=await createPersonalDataControl({...dataControlOptions,db}).materialize(p,{requestId:path.split('/')[5],consent:body.consent});return Response.json({data:result});}
   if(request.method==='POST'&&/^\/api\/v1\/account\/exports\/[a-f0-9-]{36}\/download$/i.test(path)){const body=await request.json();const result=await createPersonalDataControl({...dataControlOptions,db}).download(p,{id:path.split('/')[5],token:body.token});return Response.json({data:{content_base64:result.bytes.toString('base64'),filename:result.filename,content_type:result.content_type,sha256:result.sha256}});}
   }catch(e){return error(e.status??500,e.code??'DATA_REQUEST_FAILED');}
  }
  try{return await database.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
   const membership=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[p.organization_id,p.user_id])).rows[0];
   if(!membership&&!acceptingInvite)throw error(403,'MEMBERSHIP_DENIED');
   p.role=({owner:'Owner',admin:'Organization Admin',member:'Operator',billing:'Billing Manager',viewer:'Viewer'})[membership?.role];
   p.memberships=p.memberships.map(m=>m.organization_id===p.organization_id?{...m,role:p.role}:m);
   p.scopes=['business:read','commerce:read','account:data:export','account:data:download'];
   if(['owner','admin','member'].includes(membership?.role))p.scopes.push('business:write','commerce:write');
   if(['owner','admin'].includes(membership?.role))p.scopes.push('business:pii');
   if(['threads','memory','insights','routines','voice','staff'].includes(kind)&&!p.product_rights.includes('ai-staff'))throw error(403,'AI_STAFF_REQUIRED');
   const scoped=scopedDatabase(tx);let handler;
   if(kind==='outcome-feedback')handler=createOutcomeFeedbackHandler({...outcomeFeedbackOptions,db:scoped,resolvePrincipal});
   else if(kind==='work-center')handler=createTaskControlsHandler({db:scoped,resolvePrincipal});
   else if(['team','context','settings','notifications','search','support','account'].includes(kind))handler=createPlatformHandler({db:scoped,resolvePrincipal,auth,allowedOrigins});
   else if(['integrations','connections','clients','tools','activity','connection-tests'].includes(kind))handler=createIntegrationHandler({db:scoped,resolvePrincipal,registry:registry,bindVerifiedSlot,allowedReturnOrigins:allowedOrigins});
   else if(['threads','memory','insights','routines'].includes(kind))handler=createStaffHandler({db:scoped,resolvePrincipal});
   else if(kind==='staff')handler=createStaffManagementHandler({...workforceOptions,db:scoped,resolvePrincipal});
   else if(kind==='voice')handler=createVoiceHandler({db:scoped,resolvePrincipal,staffHandler:createStaffHandler({db:scoped,resolvePrincipal})});
   else if(['catalog','publishing','automation','orders','inventory','ads','settlements','pricing','returns'].includes(kind))handler=createCommerceHandler({db:scoped,resolvePrincipal,allowedOrigins,...commerceOptions});
   else if(path==='/api/v1/billing/change-requests')handler=createBillingChangeRequestsHandler({db:scoped,resolvePrincipal});
   else if(/^\/api\/v1\/billing\/(invoices|subscriptions)$/.test(path))handler=createBillingHandler({...billingOptions,db:scoped,resolvePrincipal});
   else if(['sources','approvals','billing'].includes(kind))handler=createControlHandler({db:scoped,resolvePrincipal,quoteSecret,checkoutAdapter});
   else if(kind==='business'){
    const business={authenticated:true,tenantId:p.organization_id,actorId:p.user_id,scopes:p.scopes,productRights:p.product_rights};
    handler=createBusinessService({repository:()=>new BusinessRepository(scoped,()=>({tenantId:business.tenantId,actorId:business.actorId,capabilities:business.scopes})),resolvePrincipal:async()=>business,allowedOrigins,
     resolveMember:async(_,id)=>{const r=(await scoped.query('SELECT user_id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,id])).rows[0];return r?{id:r.user_id,tenantId:p.organization_id,active:true}:null;},resolveSource:async(_,id,{contentHash})=>{const r=(await scoped.query('SELECT * FROM botsteam.source_grants WHERE organization_id=$1 AND id=$2',[p.organization_id,id])).rows[0];return r&&r.content_hash===contentHash?{authorized:true,id:r.id,revision:r.revision,contentHash:r.content_hash,tenantId:p.organization_id}:null;},resolveRecordSource:async(_,ref)=>{const r=(await scoped.query('SELECT id,revision FROM botsteam.source_grants WHERE organization_id=$1 AND id=$2 AND revision=$3',[p.organization_id,ref.id,ref.revision])).rows[0];return r?{authorized:true,id:r.id,revision:r.revision,tenantId:p.organization_id}:null;}});
    const url=new URL(request.url);url.pathname=url.pathname.replace('/api/v1','');request=new Request(url,request);
   }
   if(!handler)return error(404,'NOT_FOUND');
   let response=await handler(request)??error(404,'NOT_FOUND');
   if(response.status>=400)throw response;
   if(response.headers.get('content-type')?.includes('application/json')){const result=await response.clone().json();if(!result||!Object.hasOwn(result,'data'))response=Response.json({data:result,request_id:randomUUID(),observed_at:new Date().toISOString(),evidence_refs:[]},{status:response.status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});}
   return response;
  });}catch(e){return e instanceof Response?e:error(Number.isInteger(e.status)?e.status:503,e.status&&e.code?e.code:'DOMAIN_STORAGE_UNAVAILABLE');}
 };
}
export async function toFetchRequest(req,origin,maxBytes){
 maxBytes??=/^\/api\/v1\/voice\/[a-f0-9-]{36}\/audio$/.test(new URL(req.url,origin).pathname)?5242880:1048576;
 const options={method:req.method,headers:req.headers};
 if(!['GET','HEAD'].includes(req.method)){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>maxBytes)throw Object.assign(Error('Request too large'),{status:413});chunks.push(chunk);}options.body=Buffer.concat(chunks);}
 return new Request(new URL(req.url,origin),options);
}
export async function sendFetchResponse(response,res){
 const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);
 res.writeHead(response.status,{...Object.fromEntries([...response.headers].filter(([key])=>key!=='set-cookie')),'cache-control':'no-store','x-content-type-options':'nosniff'});
 if(!response.body){res.end();return;}
 const reader=response.body.getReader();let disconnected=false;
 const close=()=>{disconnected=true;reader.cancel('Client disconnected').catch(()=>{});};
 res.once('close',close);
 try{
  res.flushHeaders?.();
  while(!disconnected){const {done,value}=await reader.read();if(done)break;if(disconnected)break;
   if(!res.write(Buffer.from(value)))await new Promise((resolve,reject)=>{
    const cleanup=()=>{res.off('drain',drain);res.off('close',closed);res.off('error',error);};
    const drain=()=>{cleanup();resolve();},closed=()=>{cleanup();resolve();},error=e=>{cleanup();reject(e);};
    res.once('drain',drain);res.once('close',closed);res.once('error',error);
    if(res.destroyed)closed();
   });
  }
  if(!disconnected)res.end();
 }catch(e){await reader.cancel('Response failed').catch(()=>{});if(!res.destroyed)res.destroy(e);}
 finally{res.off('close',close);reader.releaseLock();}
}
