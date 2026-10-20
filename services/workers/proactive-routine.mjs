import {createBriefActivities} from '../../packages/ai/brief.mjs';
import {createRoutineTaskPlanner} from './routine-task-planner.mjs';
/** Server-only opt-in composition. Proposal policy must authorize every draft. */
export function createProactiveRoutineActivities({db,proposalOptions,maxDrafts=3,...options}){
 if(!Number.isSafeInteger(maxDrafts)||maxDrafts<1||maxDrafts>10)throw Error('Bounded routine draft limit required');
 const brief=createBriefActivities({...options,db});
 const plan=proposalOptions?createRoutineTaskPlanner({...options,...proposalOptions,db}):null;
 return {observeAuthorized:brief.observeAuthorized,recordSourceFindings:async ref=>{
  const recorded=await brief.recordSourceFindings(ref);if(!plan)return recorded;
  const proposals=[];for(let findingIndex=0;findingIndex<Math.min(recorded.count,maxDrafts);findingIndex++)proposals.push(await plan({...ref,findingIndex}));
  return {...recorded,proposals,proposalMode:'draft',remainingFindings:Math.max(0,recorded.count-proposals.length)};
 }};
}
