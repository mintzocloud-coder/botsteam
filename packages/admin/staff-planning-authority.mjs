import {releaseDigest,assertRuntimeAllowed} from './controls.mjs';
import {readEntitlementsInTransaction} from '../billing/index.mjs';
import {createWorkforceResolvers} from './workforce-resolvers.mjs';
const strings=v=>Array.isArray(v)&&v.length<=100&&v.every(x=>typeof x==='string'&&x.length>0)&&new Set(v).size===v.length;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
/** Explicit reviewed policy publication, never a task's posted or model-generated authority.
 * registry:templates body: purpose=staff-planning-policy, tenantIds, actorId,
 * taskRef OR routineId+routineRevision, approved=true, budgetLimit, maxDurationMs, allowedTools,
 * sourceRefs:[{id,revision,contentHash}], draftProposals=true (routine drafts only).
 * Every publication needs independent current templates evidence, as other registries do.
 */
export function createStaffPlanningAuthority({adminDb,now=()=>Date.now()}){
 const workforce=createWorkforceResolvers({adminDb,now}),taskPolicies=new WeakMap();
 async function principal(organizationId,actorId,tx){
  const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[organizationId,actorId])).rows[0];
  if(!member)return null;
  const rights=(await readEntitlementsInTransaction(tx,organizationId)).productRights;
  return rights.includes('ai-staff')?{organization_id:organizationId,user_id:actorId,role:member.role,product_rights:rights}:null;
 }
 async function publication(ref,tx){
  const p=await principal(ref.organizationId,ref.actorId,tx);if(!p)return null;
  const routine=ref.routineId?(await tx.query('SELECT actor_id,revision FROM bt_workspace_routines WHERE organization_id=$1 AND id=$2 AND enabled=true FOR SHARE',[ref.organizationId,ref.routineId])).rows[0]:null;
  if(ref.routineId&&(!routine||routine.actor_id!==ref.actorId))return null;
  const rows=(await adminDb.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section='registry:templates' AND state='published' ORDER BY id")).rows,accepted=[];
  for(const row of rows){const b=row.body;
   if(b?.purpose!=='staff-planning-policy'||b.approved!==true||!strings(b.tenantIds)||!b.tenantIds.includes(ref.organizationId)||b.actorId!==ref.actorId||!positive(b.budgetLimit)||!positive(b.maxDurationMs)||!strings(b.allowedTools)||!Array.isArray(b.sourceRefs)||!b.sourceRefs.length||b.sourceRefs.length>100||new Set(b.sourceRefs.map(s=>s?.id)).size!==b.sourceRefs.length||!b.sourceRefs.every(s=>typeof s?.id==='string'&&positive(s.revision)&&hash(s.contentHash))||!row.reviewer||row.reviewer===row.created_by||!b.version||!Array.isArray(b.evidence)||!b.evidence.length)continue;
   if(ref.taskRef?b.taskRef!==ref.taskRef||b.routineId!==undefined:b.routineId!==ref.routineId||b.taskRef!==undefined||b.routineRevision!==routine.revision)continue;
   let valid=true;for(const e of b.evidence){const proof=typeof e?.id==='string'?(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0]:null;
    if(!proof||proof.kind!=='templates'||proof.release_id!==row.id||proof.passed!==true||proof.release_digest!==releaseDigest(b)||!hash(proof.proof_digest)||typeof proof.verifier_id!=='string'||!proof.verifier_id||[row.created_by,row.reviewer].includes(proof.verifier_id)||!Number.isFinite(Date.parse(proof.created_at))||Date.parse(proof.created_at)>now()||!Number.isFinite(Date.parse(proof.expires_at))||Date.parse(proof.expires_at)<=now()){valid=false;break;}}
   if(valid)accepted.push({principal:p,policy:b,publicationRef:row.id});
  }
  return accepted.length===1?accepted[0]:null;
 }
 async function sources(ref,tx,required){
  const current=await publication(ref,tx);if(!current)return null;
  const refs=required??current.policy.sourceRefs.map(s=>s.id);
  if(!strings(refs)||!refs.length)return null;
  const result=[];for(const id of refs){const bound=current.policy.sourceRefs.find(s=>s.id===id);if(!bound)return null;
   const row=(await tx.query('SELECT id,revision,content_hash,content FROM botsteam.source_grants WHERE organization_id=$1 AND id=$2 FOR SHARE',[ref.organizationId,id])).rows[0];
   if(!row||Number(row.revision)!==bound.revision||row.content_hash!==bound.contentHash)return null;
   result.push({id:row.id,revision:Number(row.revision),contentHash:row.content_hash,content:row.content});
  }
  return {...current,sources:result};
 }
 async function taskContext(ref,tx){
  const task=(await tx.query('SELECT actor_id,evidence_refs FROM bt_tasks WHERE organization_id=$1 AND id=$2 FOR SHARE',[ref.organizationId,ref.taskRef])).rows[0];
  return task&&(!ref.actorId||task.actor_id===ref.actorId)?sources({...ref,actorId:task.actor_id},tx,task.evidence_refs):null;
 }
 const resolvePrincipal=async(ref,tx)=>(await taskContext(ref,tx))?.principal;
 const taskAuthority=async(ref,tx)=>{const c=await taskContext(ref,tx);if(c)taskPolicies.set(tx,c);return {allowed:!!c};};
 async function planningContext({principal:p,task,tx}){const c=await taskContext({organizationId:p.organization_id,actorId:p.user_id,taskRef:task.id},tx);if(!c)throw Error('Current planning sources unavailable');return {sources:c.sources,publicationRef:c.publicationRef,budgetLimit:c.policy.budgetLimit};}
 const resolveAuthority=async(ref,tx)=>{const c=await sources(ref,tx);return c?{allowed:true,...ref,publicationRef:c.publicationRef}: {allowed:false};};
 const validateSources=async({organizationId,routine,observation},tx)=>!!await sources({organizationId,actorId:routine.actor_id,routineId:routine.id},tx,observation?.evidence_refs);
 const authorizeProposal=async({principal:p,routine,observation,mode},tx)=>{const c=await sources({organizationId:p.organization_id,actorId:p.user_id,routineId:routine.id},tx,observation.evidence_refs);return mode==='draft'&&c?.policy.draftProposals===true;};
 async function resolveTaskPolicy(p,tx){
  const tenant=await workforce.resolvePolicy(p,tx),c=taskPolicies.get(tx);
  if(!tenant||!c||c.principal.user_id!==p.user_id||c.principal.organization_id!==p.organization_id)return null;
  return {...tenant,budgetLimit:Math.min(tenant.budgetLimit,c.policy.budgetLimit),maxDurationMs:Math.min(tenant.maxDurationMs,c.policy.maxDurationMs),allowedTools:tenant.allowedTools.filter(t=>c.policy.allowedTools.includes(t))};
 }
 async function validateContract(contract,c){const current=await taskContext({organizationId:c.principal.organization_id,actorId:c.principal.user_id,taskRef:c.task.id},c.tx);return !!current&&contract.budget<=current.policy.budgetLimit&&contract.deadline-now()<=current.policy.maxDurationMs&&contract.tools.every(t=>current.policy.allowedTools.includes(t))&&await workforce.validateContract(contract,c);}
 return {...workforce,resolvePolicy:resolveTaskPolicy,validateContract,resolvePrincipal,taskAuthority,planningContext,resolveAuthority,validateSources,authorizeProposal,
  assertRuntimeAllowed:ref=>assertRuntimeAllowed(adminDb,ref),
  async routineContext({organization_id,actor_id,authority}){if(authority?.organizationId!==organization_id||authority?.actorId!==actor_id)throw Error('Routine source binding required');return {organizationId:organization_id,actorId:actor_id,routineId:authority.routineId};},
  sources};
}
