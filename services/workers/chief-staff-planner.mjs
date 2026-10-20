import {randomUUID} from 'node:crypto';
import {transactionalDatabase} from '../api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const strings=v=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&x.trim())&&new Set(v).size===v.length;
const positive=v=>Number.isSafeInteger(v)&&v>0;
/** Model output selects bounded contracts only. Persisted server authority remains decisive. */
export function createChiefStaffPlanner({db,resolvePrincipal,resolvePolicy,resolveRegistry,taskAuthority,planningContext,validateContract,assertRuntimeAllowed,proposeDelegations,now=()=>Date.now()}){
 const database=transactionalDatabase(db);
 for(const callback of [resolvePrincipal,resolvePolicy,resolveRegistry,taskAuthority,planningContext,validateContract,assertRuntimeAllowed])if(typeof callback!=='function')throw Error('Chief staff authority adapters required');
 const scope=(ref,work)=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);await tx.query('INSERT INTO bt_workforce_locks(organization_id) VALUES($1) ON CONFLICT DO NOTHING',[ref.organizationId]);await tx.query('SELECT organization_id FROM bt_workforce_locks WHERE organization_id=$1 FOR UPDATE',[ref.organizationId]);return work(tx);});
 async function current(ref,tx){
  const principal=await resolvePrincipal(ref,tx);
  if(principal?.organization_id!==ref.organizationId||!uuid(principal?.user_id)||!principal.product_rights?.includes('ai-staff'))throw Error('Chief staff principal unavailable');
  const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[ref.organizationId,principal.user_id])).rows[0];
  if(!['owner','admin'].includes(member?.role))throw Error('Chief staff membership revoked');
  const task=(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[ref.organizationId,principal.user_id,ref.taskRef])).rows[0];
  if(!task||['completed-verified','failed','cancelled'].includes(task.state)||!strings(task.evidence_refs)||!task.evidence_refs.length)throw Error('Source-backed task unavailable');
  const authority=await taskAuthority({...ref,actorId:principal.user_id},tx);
  if(authority?.allowed!==true)throw Error('Task authority revoked');
  const policy=await resolvePolicy(principal,tx),templates=await resolveRegistry(principal,tx);
  if(policy?.canGovernStaff!==true||!positive(policy.budgetLimit)||!positive(policy.maxDurationMs)||!strings(policy.allowedTools)||!Array.isArray(templates))throw Error('Staff policy unavailable');
  const staff=(await tx.query("SELECT * FROM bt_workforce_staff WHERE organization_id=$1 AND actor_id=$2 AND state='active' ORDER BY id FOR UPDATE",[ref.organizationId,principal.user_id])).rows;
  const existing=(await tx.query('SELECT id FROM bt_workforce_delegations WHERE organization_id=$1 AND actor_id=$2 AND task_id=$3 ORDER BY id',[ref.organizationId,principal.user_id,task.id])).rows;
  return {principal,task,policy,templates,staff,existing};
 }
 const gate=async ref=>{const result=await assertRuntimeAllowed({organizationId:ref.organizationId,jobId:ref.taskRef});if(result===false||result?.allowed===false)throw Error('Runtime contained');};
 const receipt=(rows,replayed)=>({state:'delegated',delegationRefs:rows.map(r=>r.id),replayed});
 return async function plan(input){
  if(!input||Object.keys(input).sort().join(',')!=='organizationId,taskRef'||!uuid(input.organizationId)||!uuid(input.taskRef))throw Error('Tenant/task references required');
  const ref={organizationId:input.organizationId.toLowerCase(),taskRef:input.taskRef.toLowerCase()};
  await gate(ref);
  const snapshot=await scope(ref,async tx=>{const c=await current(ref,tx);return {...c,context:await planningContext({principal:c.principal,task:c.task,tx})};});
  if(snapshot.existing.length)return receipt(snapshot.existing,true);
  if(typeof proposeDelegations!=='function')return {state:'waiting-provider',reason:'No chief staff proposer configured'};
  // Provider I/O deliberately happens after the read transaction has committed.
  const proposals=await proposeDelegations({task:snapshot.task,context:snapshot.context,staff:snapshot.staff,templates:snapshot.templates,maxProposals:3});
  if(!Array.isArray(proposals)||proposals.length<1||proposals.length>3)throw Error('One to three delegation proposals required');
  await gate(ref);
  return scope(ref,async tx=>{
   const c=await current(ref,tx);if(c.existing.length)return receipt(c.existing,true);
   const seen=new Set(),validated=[];
   for(const proposal of proposals){
    if(!proposal||Object.keys(proposal).sort().join(',')!=='contract,staffId'||!uuid(proposal.staffId)||seen.has(proposal.staffId))throw Error('Invalid staff proposal');seen.add(proposal.staffId);
    const staff=c.staff.find(s=>s.id===proposal.staffId),contract=proposal.contract;
    const matches=staff?c.templates.filter(t=>t.id===staff.template_id&&t.version===staff.template_version&&t.published===true):[];const template=matches.length===1?matches[0]:null;
    if(!staff||!template||!strings(staff.tools)||!strings(template.tools)||!positive(template.budget)||!contract||!positive(contract.budget)||contract.budget>Math.min(staff.budget,template.budget,c.policy.budgetLimit)||!strings(contract.tools)||contract.tools.some(t=>!staff.tools.includes(t)||!template.tools.includes(t)||!c.policy.allowedTools.includes(t))||!strings(contract.evidenceRefs)||!contract.evidenceRefs.length||contract.evidenceRefs.some(e=>!c.task.evidence_refs.includes(e))||contract.templateVersion!==template.version||contract.outputSchema!==template.outputSchema||!Number.isSafeInteger(contract.deadline)||contract.deadline<=now()||contract.deadline-now()>c.policy.maxDurationMs)throw Error('Delegation exceeds current bounds');
    if(await validateContract(contract,{...c,staff,template,tx})!==true)throw Error('Contract validation failed');
    const reserved=(await tx.query("SELECT COALESCE(sum((contract->>'budget')::integer),0) AS budget FROM bt_workforce_delegations WHERE organization_id=$1 AND actor_id=$2 AND staff_id=$3",[ref.organizationId,c.principal.user_id,staff.id])).rows[0];
    if(Number(reserved.budget)+contract.budget>Math.min(staff.budget,template.budget))throw Error('Staff budget exhausted');
    validated.push({staff,contract});
   }
   if(validated.reduce((sum,p)=>sum+p.contract.budget,0)>c.policy.budgetLimit)throw Error('Plan budget exceeded');
   const rows=[];for(const {staff,contract} of validated)rows.push((await tx.query('INSERT INTO bt_workforce_delegations(id,organization_id,actor_id,staff_id,task_id,contract) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[randomUUID(),ref.organizationId,c.principal.user_id,staff.id,ref.taskRef,JSON.stringify(contract)])).rows[0]);
   return receipt(rows,false);
  });
 };
}
