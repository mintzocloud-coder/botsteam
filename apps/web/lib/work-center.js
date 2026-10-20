/** @typedef {'queued'|'running'|'waiting-approval'|'waiting-provider'|'unknown-effect'|'verifying'|'completed-verified'|'failed'|'cancelled'} TaskState */
/** @typedef {{id:string,organizationId:string,objective:string,state:TaskState,revision:number,createdAt:string,evidenceRefs:string[],result:{kind?:string,reason?:string,externalEffect?:boolean}|null}} WorkTask */
export const taskStates=Object.freeze(['queued','running','waiting-approval','waiting-provider','unknown-effect','verifying','completed-verified','failed','cancelled']);
export const taskStateDescription=Object.freeze({queued:'Accepted and awaiting a worker.',running:'Work is in progress.', 'waiting-approval':'Waiting for a review decision.', 'waiting-provider':'Waiting for a configured provider or a usable provider response.', 'unknown-effect':'The outcome is uncertain. Reconciliation is required before further action.',verifying:'Checking execution evidence.', 'completed-verified':'The backend recorded verified completion.',failed:'The backend recorded a failure.',cancelled:'The backend recorded cancellation.'});
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
/** Pick supported display fields only; arbitrary command/results never become rendered authority. */
export function workTask(value,organizationId){
 if(!value||!uuid(value.id)||value.organization_id!==organizationId||!text(value.objective,4000)||!taskStates.includes(value.state)||!Number.isSafeInteger(value.revision)||value.revision<1||!date(value.created_at))throw Error('Task response has an unsupported format. Refresh work to revalidate.');
 const refs=value.evidence_refs??[];
 if(!Array.isArray(refs)||refs.length>1000||refs.some(ref=>!text(ref,1000))||new Set(refs).size!==refs.length)throw Error('Task evidence has an unsupported format.');
 const result=value.result&&typeof value.result==='object'&&!Array.isArray(value.result)?value.result:null;
 return {id:value.id,organizationId,objective:value.objective,state:value.state,revision:value.revision,createdAt:value.created_at,evidenceRefs:[...refs],result:result?{...(text(result.kind,200)?{kind:result.kind}:{}),...(text(result.reason,2000)?{reason:result.reason}:{}),...(typeof result.external_effect==='boolean'?{externalEffect:result.external_effect}:{})}:null};
}
const message=(body,fallback)=>typeof body?.error?.message==='string'?body.error.message:typeof body?.error==='string'?body.error:fallback;
/** Same-origin read routes resolve the current authenticated organization on every refresh. */
export function createWorkCenterReader(fetchImpl=fetch){
 return async function read(taskId){
  if(taskId!==undefined&&!uuid(taskId))throw Error('Invalid task reference.');
  const session=await fetchImpl('/api/session',{cache:'no-store'}),identity=await session.json();
  if(!session.ok)throw Error(message(identity,'Sign in to load your work.'));
  const organizationId=identity?.data?.organization_id;if(!uuid(organizationId))throw Error('Current organization is unavailable.');
  const response=await fetchImpl('/api/work'+(taskId?'/'+taskId:''),{cache:'no-store',headers:{'x-organization-id':organizationId}}),body=await response.json();
  if(!response.ok)throw Error(message(body,'Work records are unavailable.'));
  if(body.observed_at!==undefined&&!date(body.observed_at))throw Error('Task observation timestamp is invalid.');
  const observedAt=body.observed_at??null;
  if(taskId){const task=workTask(body.data,organizationId);if(task.id!==taskId)throw Error('Task response does not match the requested task.');return {organizationId,observedAt,task};}
  if(!Array.isArray(body.data))throw Error('Task list has an unsupported format.');
  const tasks=body.data.map(row=>workTask(row,organizationId));if(new Set(tasks.map(task=>task.id)).size!==tasks.length)throw Error('Task list contains duplicate records.');
  return {organizationId,observedAt,tasks};
 };
}
/** Recorded transitions only, with exact revision binding to the inspected task. */
export async function readTaskHistory(task,fetchImpl=fetch){
 const response=await fetchImpl('/api/work/'+task.id+'/history',{cache:'no-store',headers:{'x-organization-id':task.organizationId}}),body=await response.json();
 if(!response.ok)throw Error(message(body,'Task history is unavailable.'));
 if(body.data?.taskRef!==task.id||body.data.currentRevision!==task.revision||!Array.isArray(body.data.events))throw Error('Task changed. Refresh its current revision.');
 let previous=0;return body.data.events.map(event=>{if(!Number.isSafeInteger(event.revision)||event.revision<=previous||event.revision>task.revision||!taskStates.includes(event.state)||!date(event.recorded_at)||!Array.isArray(event.evidence_refs)||event.evidence_refs.some(ref=>!text(ref,1000)))throw Error('Task history has an unsupported format.');previous=event.revision;return {revision:event.revision,state:event.state,recordedAt:event.recorded_at,evidenceRefs:[...event.evidence_refs]};});
}
export async function cancelQueuedTask(task,confirmed,fetchImpl=fetch){
 if(!confirmed||task.state!=='queued'||!Number.isSafeInteger(task.revision)||task.revision<1)throw Error('Review and confirm the exact queued task revision.');
 const session=await fetchImpl('/api/session',{cache:'no-store'}),identity=await session.json();if(!session.ok||identity?.data?.organization_id!==task.organizationId)throw Error('Organization changed. Refresh work before cancelling.');
 const response=await fetchImpl('/api/work/'+task.id+'/cancel',{method:'POST',headers:{'content-type':'application/json','x-organization-id':task.organizationId},body:JSON.stringify({expectedRevision:task.revision}),cache:'no-store'}),body=await response.json();
 if(!response.ok)throw Error(message(body,'Task cancellation is not confirmed. Refresh work.'));
 if(body.data?.id!==task.id||body.data.state!=='cancelled'||body.data.revision!==task.revision+1)throw Error('Task cancellation response is invalid. Refresh work.');return body.data;
}
