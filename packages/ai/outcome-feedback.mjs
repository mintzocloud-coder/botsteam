import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalize} from '../policy/index.mjs';
import {readEntitlementsInTransaction} from '../billing/index.mjs';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
export const outcomeFeedbackMigration=readFileSync(new URL('./outcome-feedback.sql',import.meta.url),'utf8');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const digest=value=>createHash('sha256').update(canonicalize(value)).digest('hex');
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
function input(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['requestId','taskId','expectedRevision','rating','useful','correction'].includes(k))||!uuid(body.requestId)||!uuid(body.taskId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1||!Number.isSafeInteger(body.rating)||body.rating<1||body.rating>5||typeof body.useful!=='boolean'||body.correction!==undefined&&(typeof body.correction!=='string'||body.correction.length>2000))fail(422,'INVALID_OUTCOME_FEEDBACK');
 return {requestId:body.requestId.toLowerCase(),taskId:body.taskId.toLowerCase(),expectedRevision:body.expectedRevision,rating:body.rating,useful:body.useful,correction:body.correction?.trim()||''};
}
const safe=row=>({id:row.id,taskId:row.task_id,taskRevision:row.task_revision,rating:row.rating,useful:row.useful,correction:row.correction,recordedAt:new Date(row.recorded_at).toISOString(),classification:'user-reported-on-verified-task',businessOutcomeVerified:false,policyChanged:false});
/** Feedback never modifies prompts, memory, policy, permissions or execution.
 * Unknown provider evidence requires a trusted current resolver returning an exact
 * independently verified digest/version/expiry. No customer supplied proof is trusted.
 */
export function createOutcomeFeedbackService({db,resolveEvidence,clock=()=>new Date()}){
 const database=transactionalDatabase(db);
 const tenant=(p,work)=>database.transaction(async tx=>{
  if(!uuid(p?.organization_id)||!uuid(p?.user_id))fail(401,'AUTHENTICATION_REQUIRED');
  await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
  const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[p.organization_id,p.user_id])).rows[0];
  if(!member||!(await readEntitlementsInTransaction(tx,p.organization_id)).productRights.includes('ai-staff'))fail(403,'CURRENT_FEEDBACK_ACCESS_DENIED');
  return work(tx,member);
 });
 const task=async(tx,p,id)=>{
  const row=(await tx.query('SELECT id,actor_id,state,revision,evidence_refs,result FROM bt_tasks WHERE organization_id=$1 AND id=$2 FOR SHARE',[p.organization_id,id])).rows[0];
  if(!row||row.actor_id!==p.user_id)fail(404,'TASK_NOT_FOUND');
  if(row.state!=='completed-verified'||!Array.isArray(row.evidence_refs)||!row.evidence_refs.length||row.evidence_refs.length>50||new Set(row.evidence_refs).size!==row.evidence_refs.length)fail(409,'VERIFIED_TASK_REQUIRED');
  return row;
 };
 async function evidence(tx,p,row){
  const versions=[];let reads=0;
  const read=async(ref,depth=0,seen=new Set(),expectedTask=row)=>{
   if(++reads>200||typeof ref!=='string'||ref.length>256||depth>3||seen.has(ref))fail(409,'CURRENT_OUTCOME_EVIDENCE_REQUIRED');
   const next=new Set(seen);next.add(ref);const match=/^(workspace-message|message|source|task):([a-f0-9-]{36})$/i.exec(ref);
   if(match&&uuid(match[2])){
    const [,kind,id]=match;
    if(kind==='source'){
     const source=(await tx.query('SELECT id,revision,content_hash,content,created_by FROM botsteam.source_grants WHERE organization_id=$1 AND id=$2 FOR SHARE',[p.organization_id,id])).rows[0];
     if(!source||source.created_by!==p.user_id||!Number.isSafeInteger(source.revision)||!/^[a-f0-9]{64}$/.test(source.content_hash))fail(409,'CURRENT_OUTCOME_SOURCE_REQUIRED');
     return {ref,revision:source.revision,digest:digest({hash:source.content_hash,content:source.content})};
    }
    if(kind==='task'){const linked=await task(tx,p,id),sources=[];for(const source of linked.evidence_refs)sources.push(await read(source,depth+1,next,linked));return {ref,revision:linked.revision,digest:digest({linked,sources})};}
    const messages=(await tx.query(kind==='workspace-message'?'SELECT id,revision,content,sources,task_id FROM bt_workspace_messages WHERE organization_id=$1 AND actor_id=$2 AND role=\'assistant\' AND task_id=$3 FOR SHARE':'SELECT id,revision,content,sources,task_id FROM bt_workspace_messages WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR SHARE',[p.organization_id,p.user_id,id])).rows;
    if(messages.length!==1||kind==='workspace-message'&&messages[0].task_id!==expectedTask.id)fail(409,'CURRENT_OUTCOME_MESSAGE_REQUIRED');
    const message=messages[0];if(!Array.isArray(message.sources)||message.sources.length>50)fail(409,'CURRENT_OUTCOME_SOURCE_REQUIRED');
    const sources=[];for(const source of message.sources)sources.push(await read(source,depth+1,next,expectedTask));
    return {ref,revision:message.revision,digest:digest({message,sources})};
   }
   if(typeof resolveEvidence!=='function')fail(409,'CURRENT_OUTCOME_EVIDENCE_REQUIRED');
   const proof=await resolveEvidence({client:tx,principal:p,task:row,reference:ref});
   if(proof?.verified!==true||proof.reference!==ref||typeof proof.version!=='string'||!proof.version||proof.version.length>160||!/^[a-f0-9]{64}$/.test(proof.digest)||!Number.isFinite(Date.parse(proof.observedAt))||!Number.isFinite(Date.parse(proof.expiresAt))||Date.parse(proof.observedAt)>clock().getTime()||Date.parse(proof.expiresAt)<=clock().getTime())fail(409,'CURRENT_OUTCOME_EVIDENCE_REQUIRED');
   return {ref,version:proof.version,digest:proof.digest,observedAt:proof.observedAt,expiresAt:proof.expiresAt};
  };
  for(const ref of row.evidence_refs)versions.push(await read(ref));return versions;
 }
 return {
  async submit(p,body){const b=input(body);return tenant(p,async(tx,member)=>{
   if(!['owner','admin','member'].includes(member.role))fail(403,'FEEDBACK_WRITE_DENIED');
   await tx.query('INSERT INTO bt_outcome_feedback_keys(organization_id,id,actor_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[p.organization_id,b.requestId,p.user_id]);
   const key=(await tx.query('SELECT actor_id FROM bt_outcome_feedback_keys WHERE organization_id=$1 AND id=$2 FOR UPDATE',[p.organization_id,b.requestId])).rows[0];if(key.actor_id!==p.user_id)fail(409,'FEEDBACK_IDEMPOTENCY_CONFLICT');
   const row=await task(tx,p,b.taskId);if(row.revision!==b.expectedRevision)fail(409,'TASK_REVISION_CHANGED');
   const currentEvidence=await evidence(tx,p,row),hash=digest(b),taskDigest=digest(row);
   const old=(await tx.query('SELECT * FROM bt_outcome_feedback WHERE organization_id=$1 AND id=$2',[p.organization_id,b.requestId])).rows[0];
   if(old){if(old.payload_digest!==hash)fail(409,'FEEDBACK_IDEMPOTENCY_CONFLICT');if(old.task_digest!==taskDigest||digest(old.evidence)!==digest(currentEvidence))fail(409,'OUTCOME_EVIDENCE_CHANGED');return {...safe(old),duplicate:true};}
   const saved=(await tx.query('INSERT INTO bt_outcome_feedback(organization_id,id,actor_id,task_id,task_revision,payload_digest,task_digest,evidence,rating,useful,correction) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *',[p.organization_id,b.requestId,p.user_id,row.id,row.revision,hash,taskDigest,JSON.stringify(currentEvidence),b.rating,b.useful,b.correction])).rows[0];
   return {...safe(saved),duplicate:false};
  });},
  async list(p,taskId){if(!uuid(taskId))fail(422,'EXACT_TASK_REQUIRED');return tenant(p,async tx=>{
   const row=await task(tx,p,taskId),currentEvidence=await evidence(tx,p,row),taskDigest=digest(row);
   const rows=(await tx.query('SELECT * FROM bt_outcome_feedback WHERE organization_id=$1 AND actor_id=$2 AND task_id=$3 ORDER BY recorded_at DESC,id LIMIT 100',[p.organization_id,p.user_id,taskId])).rows;
   return rows.filter(x=>x.task_digest===taskDigest&&digest(x.evidence)===digest(currentEvidence)).map(safe);
  });}
 };
}
export function createOutcomeFeedbackHandler({db,resolvePrincipal,...options}){
 const service=createOutcomeFeedbackService({db,...options});
 return async request=>{try{
  const path=new URL(request.url).pathname,match=/^\/api\/v1\/outcome-feedback(?:\/([a-f0-9-]{36}))?$/i.exec(path);
  if(!match)fail(404,'NOT_FOUND');const principal=await resolvePrincipal(request);
  if(request.method==='GET'&&match[1])return Response.json({data:await service.list(principal,match[1])},{headers:{'cache-control':'no-store'}});
  if(request.method!=='POST'||match[1])fail(405,'METHOD_NOT_ALLOWED');
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')fail(415,'JSON_REQUIRED');
  const reader=request.body?.getReader();if(!reader)fail(400,'INVALID_JSON');let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();fail(413,'FEEDBACK_TOO_LARGE');}chunks.push(value);}}finally{reader.releaseLock();}let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{fail(400,'INVALID_JSON');}
  const result=await service.submit(principal,body);return Response.json({data:result},{status:result.duplicate?200:201,headers:{'cache-control':'no-store'}});
 }catch(error){return Response.json({error:{code:error.status?error.code:'OUTCOME_FEEDBACK_UNAVAILABLE'}},{status:error.status??503,headers:{'cache-control':'no-store'}});}};
}
