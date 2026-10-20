import {createHash,randomUUID} from 'node:crypto';
import {createRoutineGuard} from '../../packages/ai/brief.mjs';
import {PostgresTaskRepository} from '../api/task-repository.mjs';
import {transactionalDatabase} from '../api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
/** Source-backed review drafts only; scheduling never grants approval or write authority. */
export function createRoutineTaskPlanner({db,resolveAuthority,validateSources,assertRuntimeAllowed,authorizeProposal}){
 const database=transactionalDatabase(db),guard=createRoutineGuard({resolveAuthority,validateSources,assertRuntimeAllowed});
 if(typeof authorizeProposal!=='function')throw Error('Current proposal policy/budget authorizer required');
 return async ref=>{
  if(!ref||Object.keys(ref).sort().join(',')!=='findingIndex,observationRef,organizationId,routineId'||![ref.organizationId,ref.routineId,ref.observationRef].every(uuid)||!Number.isSafeInteger(ref.findingIndex)||ref.findingIndex<0||ref.findingIndex>=50)throw Error('Routine observation/finding references required');
  return database.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);
   const observation=(await tx.query('SELECT * FROM bt_brief_observations WHERE organization_id=$1 AND routine_id=$2 AND id=$3 FOR UPDATE',[ref.organizationId,ref.routineId,ref.observationRef])).rows[0];
   if(!observation)throw Error('Source observation unavailable');
   const {routine,authority}=await guard(ref,tx,{actorId:observation.actor_id,observation}),finding=observation.findings[ref.findingIndex];
   if(!finding||typeof finding.summary!=='string'||!finding.summary.trim()||!Array.isArray(finding.sources)||!finding.sources.length||finding.sources.some(s=>!observation.evidence_refs.includes(s)))throw Error('Source finding unavailable');
   const principal={organization_id:ref.organizationId,user_id:observation.actor_id};
   if(await authorizeProposal({principal,routine,authority,observation,finding,mode:'draft'},tx)!==true)throw Error('Proposal policy or budget denied');
   const key='routine-draft:'+createHash('sha256').update(JSON.stringify([ref.organizationId,observation.id,ref.findingIndex])).digest('hex');
   // Reuse the actual repository on the already-authorized transaction, avoiding nested transactions.
   const repository=new PostgresTaskRepository({transaction:work=>work(tx)});
   const task=await repository.accept(principal,{command_id:randomUUID(),correlation_id:randomUUID(),idempotency_key:key,payload:{kind:'routine-proposal',objective:'Review a source-backed routine finding',mode:'draft',draft_only:true,external_writes_allowed:false,requires_review:true,routine_id:routine.id,observation_ref:observation.id,finding_index:ref.findingIndex}});
   return {taskRef:task.id,state:task.state,mode:'draft',requiresReview:true};
  });
 };
}
