import {createStaffPlanningAuthority} from '../../packages/admin/staff-planning-authority.mjs';
import {createChiefStaffPlanner} from './chief-staff-planner.mjs';
import {createProactiveRoutineActivities} from './proactive-routine.mjs';
import {transactionalDatabase} from '../api/transaction.mjs';
/** Server-owned provider functions receive SQL-backed context and have no authority role. */
export function createStaffPlanningComposition({db,adminDb,proposeDelegations,observeSources,now=()=>Date.now(),maxDrafts=3}){
 const authority=createStaffPlanningAuthority({adminDb,now}),database=transactionalDatabase(db);
 const readSources=typeof observeSources==='function'?async input=>{
  const ref=await authority.routineContext(input);
  const context=await database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);const c=await authority.sources(ref,tx);if(!c)throw Error('Routine sources unavailable');return c;});
  return observeSources({objective:input.objective,sources:context.sources,budgetLimit:context.policy.budgetLimit,allowedTools:context.policy.allowedTools,publicationRef:context.publicationRef});
 }:undefined;
 return {
  planTask:createChiefStaffPlanner({db,...authority,proposeDelegations,now}),
  routineActivities:createProactiveRoutineActivities({db,...authority,readSources,maxDrafts,proposalOptions:{authorizeProposal:authority.authorizeProposal}})
 };
}
