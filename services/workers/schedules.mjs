import {createHash} from 'node:crypto';import {ScheduleOverlapPolicy} from '@temporalio/client';
/** All recurrence is delegated to Temporal. Consequential writes are excluded from scheduled actions. */
export async function createReadOnlyRoutine(client,input){
 const {organizationId,routineId,timezone,cron,commandRef,taskQueue}=input;
 if([organizationId,routineId,timezone,cron,commandRef,taskQueue].some(v=>typeof v!=='string'||!v.trim())||(input.mode&&input.mode!=='read-only'))throw Error('invalid read-only schedule');
 try{new Intl.DateTimeFormat('en',{timeZone:timezone}).format();}catch{throw Error('invalid timezone');}
 const scheduleId='bt-observe-'+createHash('sha256').update(JSON.stringify([organizationId,routineId])).digest('hex');
 return client.schedule.create({scheduleId,spec:{cronExpressions:[cron],timezone},action:{type:'startWorkflow',workflowType:'observeRoutine',taskQueue,args:[{organizationId,routineId,commandRef,mode:'read-only'}]},policies:{overlap:ScheduleOverlapPolicy.SKIP,catchupWindow:'1 minute'},state:{paused:false}});
}
