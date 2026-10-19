import {createHash,randomUUID} from 'node:crypto';import {ScheduleOverlapPolicy,ScheduleNotFoundError,ScheduleAlreadyRunning} from '@temporalio/client';
/** All recurrence is delegated to Temporal. Consequential writes are excluded from scheduled actions. */
export async function createReadOnlyRoutine(client,input){
 const {organizationId,routineId,timezone,cron,commandRef,taskQueue}=input;
 if([organizationId,routineId,timezone,cron,commandRef,taskQueue].some(v=>typeof v!=='string'||!v.trim())||(input.mode&&input.mode!=='read-only'))throw Error('invalid read-only schedule');
 try{new Intl.DateTimeFormat('en',{timeZone:timezone}).format();}catch{throw Error('invalid timezone');}
 const scheduleId='bt-observe-'+createHash('sha256').update(JSON.stringify([organizationId,routineId])).digest('hex');
 return client.schedule.create({scheduleId,spec:{cronExpressions:[cron],timezone},action:{type:'startWorkflow',workflowType:'observeRoutine',taskQueue,args:[{organizationId,routineId,commandRef,mode:'read-only'}]},policies:{overlap:ScheduleOverlapPolicy.SKIP,catchupWindow:'1 minute'},state:{paused:false}});
}

/** Monotonic schedule projection. ScheduleHandle.update in the installed SDK does
 * not send a conflict token, so use the public workflow service CAS operation.
 * Revision metadata lives in schedule notes, never workflow input. Conflicts and
 * ambiguous responses throw; the durable outbox retries from a fresh describe.
 */
export function createRoutineScheduleSync(client,{taskQueue='botsteam-governed',resolveCommandRef,namespace=client?.options?.namespace??'default'}={}){
 if(typeof resolveCommandRef!=='function'||!client?.schedule||!client?.workflowService?.updateSchedule)throw Error('Temporal CAS service and routine command resolver required');
 return async input=>{
  const {organizationId,routineId,revision,timezone,cron,paused}=input;
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(!uuid.test(organizationId)||!uuid.test(routineId)||!Number.isSafeInteger(revision)||revision<1||typeof paused!=='boolean'||input.mode!=='read-only'||typeof cron!=='string'||!/^\S+(?:\s+\S+){4}$/.test(cron)||typeof taskQueue!=='string'||!taskQueue.trim())throw Error('Invalid routine schedule projection');
  new Intl.DateTimeFormat('en',{timeZone:timezone}).format();
  const commandRef=await resolveCommandRef({organizationId,routineId});if(!uuid.test(commandRef))throw Error('Routine command reference required');
  const scheduleId='bt-observe-'+createHash('sha256').update(JSON.stringify([organizationId,routineId])).digest('hex');
  const marker={organizationId,routineId,revision,timezone,cron,paused,commandRef,taskQueue};
  const note=JSON.stringify(marker),receipt={accepted:true,organizationId,routineId,revision};
  const handle=client.schedule.getHandle(scheduleId);
  let description;
  try{description=await handle.describe();}
  catch(error){
   if(!(error instanceof ScheduleNotFoundError))throw error;
   try{await client.schedule.create({scheduleId,spec:{cronExpressions:[cron],timezone},action:{type:'startWorkflow',workflowType:'observeRoutine',taskQueue,args:[{organizationId,routineId,commandRef,mode:'read-only'}]},policies:{overlap:ScheduleOverlapPolicy.SKIP,catchupWindow:'1 minute'},state:{paused,note}});return receipt;}
   catch(createError){if(!(createError instanceof ScheduleAlreadyRunning)||createError.scheduleId!==scheduleId)throw createError;description=await handle.describe();}
  }
  let previous;try{previous=JSON.parse(description.state?.note);}catch{throw Error('Unmanaged routine schedule');}
  if(previous.organizationId!==organizationId||previous.routineId!==routineId||!Number.isSafeInteger(previous.revision)||previous.commandRef!==commandRef||previous.taskQueue!==taskQueue)throw Error('Routine schedule identity mismatch');
  if(previous.revision>revision)throw Error('Stale routine projection');
  if(previous.revision===revision){if(description.state.paused!==paused||JSON.stringify(previous)!==note)throw Error('Routine revision content mismatch');return receipt;}
  const raw=description.raw;
  if(!raw?.conflictToken?.length||!raw.schedule?.action)throw Error('Temporal schedule CAS token required');
  await client.workflowService.updateSchedule({namespace,scheduleId,conflictToken:raw.conflictToken,requestId:randomUUID(),schedule:{...raw.schedule,spec:{cronString:[cron],timezoneName:timezone},state:{...raw.schedule.state,paused,notes:note}}});
  return receipt;
 };
}
