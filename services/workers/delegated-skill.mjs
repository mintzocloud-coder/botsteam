import {randomUUID} from 'node:crypto';
import {transactionalDatabase} from '../api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const refs=ref=>{if(!ref||Object.keys(ref).some(k=>!['organizationId','delegationId'].includes(k))||!uuid(ref.organizationId)||!uuid(ref.delegationId))throw Error('Only tenant/delegation references allowed');};
/** Workflow body: bind activities with Temporal proxyActivities in workflows.mjs. */
export async function delegatedSkill(ref,activities){refs(ref);return activities.executeDelegatedSkill(ref);}
/** Server-only activity dependencies. Only independently vetted read-only/draft skill adapters are eligible. */
export function createDelegatedSkillActivities({db,resolvePrincipal,resolvePolicy,resolveRegistry,validateContract,resolveSkill,assertRuntimeAllowed,now=()=>Date.now(),leaseMs=120000}){
 const database=transactionalDatabase(db);if(!Number.isSafeInteger(leaseMs)||leaseMs<=0||leaseMs>120000)throw Error('Invalid lease bound');
 const scope=(ref,work)=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);return work(tx);});
 async function gate(ref){if(typeof assertRuntimeAllowed!=='function')throw Error('Runtime containment gate required');const result=await assertRuntimeAllowed({organizationId:ref.organizationId,jobId:ref.delegationId});if(result===false||result?.allowed===false)throw Error('Runtime contained');}
 async function load(ref,tx){
  const d=(await tx.query('SELECT * FROM bt_workforce_delegations WHERE organization_id=$1 AND id=$2 FOR UPDATE',[ref.organizationId,ref.delegationId])).rows[0];if(!d)throw Error('Delegation unavailable');
  const task=(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR SHARE',[ref.organizationId,d.actor_id,d.task_id])).rows[0];
  const staff=(await tx.query('SELECT * FROM bt_workforce_staff WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR SHARE',[ref.organizationId,d.actor_id,d.staff_id])).rows[0];
  return {d,task,staff};
 }
 async function authority(ref,tx,ctx){
  if(!ctx.task||!ctx.staff||ctx.staff.state!=='active'||typeof resolvePrincipal!=='function'||typeof resolvePolicy!=='function'||typeof resolveRegistry!=='function'||typeof validateContract!=='function')return null;
  const principal=await resolvePrincipal({organizationId:ref.organizationId,actorId:ctx.d.actor_id},tx);if(principal?.organization_id!==ref.organizationId||principal?.user_id!==ctx.d.actor_id)return null;
  const policy=await resolvePolicy(principal,tx),registry=await resolveRegistry(principal,tx);const template=registry?.find(t=>t.id===ctx.staff.template_id&&t.version===ctx.staff.template_version&&t.published===true);
  const total=(await tx.query("SELECT count(*)::integer AS count,COALESCE(sum(budget),0)::integer AS budget FROM bt_workforce_staff WHERE organization_id=$1 AND state='active'",[ref.organizationId])).rows[0];
  if(!Number.isSafeInteger(policy?.capacityLimit)||!Number.isSafeInteger(policy?.budgetLimit)||total.count>policy.capacityLimit||total.budget>policy.budgetLimit)return null;
  if(!policy||!template||await validateContract(ctx.d.contract,{principal,task:ctx.task,staff:ctx.staff,template,policy,tx})!==true)return null;
  return {...ctx,principal,policy,template};
 }
 const transition=(ref,token,state,code)=>scope(ref,tx=>tx.query('UPDATE bt_workforce_delegations SET state=$4,failure_code=$5,lease_token=NULL,lease_until=NULL WHERE organization_id=$1 AND id=$2 AND lease_token=$3 RETURNING state',[ref.organizationId,ref.delegationId,token,state,code]));
 async function executeDelegatedSkill(ref){
  refs(ref);await gate(ref);
  const claimed=await scope(ref,async tx=>{
   const ctx=await load(ref,tx),{d}=ctx;if(['completed','failed'].includes(d.state))return {terminal:d.state};if(d.state==='running'&&new Date(d.lease_until).getTime()>now())return {terminal:'running'};
   const auth=await authority(ref,tx,ctx);if(!auth){await tx.query("UPDATE bt_workforce_delegations SET state='failed',failure_code='authority-revoked',lease_token=NULL,lease_until=NULL WHERE organization_id=$1 AND id=$2",[ref.organizationId,d.id]);return {terminal:'failed'};}
   const token=randomUUID();await tx.query("UPDATE bt_workforce_delegations SET state='running',lease_token=$3,lease_until=$4,failure_code=NULL WHERE organization_id=$1 AND id=$2",[ref.organizationId,d.id,token,new Date(now()+leaseMs).toISOString()]);return {...auth,token};
  });
  if(claimed.terminal)return {state:claimed.terminal,delegationId:ref.delegationId};
  const {token}=claimed;await gate(ref);
  // Refresh all gates after claiming, immediately before provider execution.
  const current=await scope(ref,async tx=>{const ctx=await load(ref,tx);if(ctx.d.lease_token!==token)return null;return authority(ref,tx,ctx);});
  if(!current){await transition(ref,token,'failed','authority-revoked');return {state:'failed',delegationId:ref.delegationId};}
  const skill=typeof resolveSkill==='function'?await resolveSkill(current.template):null;
  if(!skill||typeof skill.execute!=='function'){await transition(ref,token,'waiting-provider','handler-unavailable');return {state:'waiting-provider',delegationId:ref.delegationId};}
  const allowedMode=m=>['read-only','draft'].includes(m);
  if(!allowedMode(skill.mode)||!Array.isArray(skill.tools)||skill.tools.some(t=>!allowedMode(t.mode))||current.d.contract.tools.some(id=>!skill.tools.some(t=>t.id===id))||typeof skill.validateOutput!=='function'||typeof skill.validateEvidence!=='function'){await transition(ref,token,'failed','unsafe-skill-contract');return {state:'failed',delegationId:ref.delegationId};}
  let result;
  try{await gate(ref);result=await skill.execute({idempotencyKey:ref.delegationId,organizationId:ref.organizationId,actorId:current.d.actor_id,taskId:current.task.id,contract:structuredClone(current.d.contract),tools:[...current.d.contract.tools],maxBudget:current.d.contract.budget,deadline:current.d.contract.deadline});}
  catch(error){if(error?.code==='PROVIDER_UNAVAILABLE'){await transition(ref,token,'waiting-provider','provider-unavailable');return {state:'waiting-provider',delegationId:ref.delegationId};}await transition(ref,token,'failed','skill-execution-failed');throw Error('Delegated skill execution failed');}
  if(!result){await transition(ref,token,'waiting-provider','provider-unavailable');return {state:'waiting-provider',delegationId:ref.delegationId};}
  let runtimeAllowed=true;try{await gate(ref);}catch{runtimeAllowed=false;}
  return scope(ref,async tx=>{
   const ctx=await load(ref,tx);if(ctx.d.lease_token!==token)return {state:ctx.d.state,delegationId:ref.delegationId};
   const auth=await authority(ref,tx,ctx);
   if(Number.isSafeInteger(result.budgetSpent)&&result.budgetSpent>=0)await tx.query('INSERT INTO bt_workforce_usage(organization_id,actor_id,delegation_id,budget_spent) VALUES($1,$2,$3,$4) ON CONFLICT(delegation_id) DO NOTHING',[ref.organizationId,ctx.d.actor_id,ctx.d.id,result.budgetSpent]);
   const valid=runtimeAllowed&&auth&&Number.isSafeInteger(result.budgetSpent)&&result.budgetSpent>=0&&result.budgetSpent<=ctx.d.contract.budget&&Array.isArray(result.evidenceRefs)&&result.evidenceRefs.length>0&&result.evidenceRefs.every(v=>typeof v==='string'&&v.length>0)&&await skill.validateOutput(result.output,{schema:auth.template.outputSchema,template:auth.template,contract:ctx.d.contract})===true&&await skill.validateEvidence(result.evidenceRefs,{...auth,tx})===true;
   if(!valid){await tx.query("UPDATE bt_workforce_delegations SET state='failed',failure_code='invalid-output-or-authority',lease_token=NULL,lease_until=NULL WHERE organization_id=$1 AND id=$2",[ref.organizationId,ctx.d.id]);return {state:'failed',delegationId:ref.delegationId};}
   await tx.query("UPDATE bt_workforce_delegations SET state='completed',output=$3,output_evidence_refs=$4,completed_at=$5,lease_token=NULL,lease_until=NULL WHERE organization_id=$1 AND id=$2",[ref.organizationId,ctx.d.id,JSON.stringify(result.output),JSON.stringify(result.evidenceRefs),new Date(now()).toISOString()]);return {state:'completed',delegationId:ref.delegationId};
  });
 }
 return {executeDelegatedSkill};
}
