import {createHash} from 'node:crypto';import {WorkflowExecutionAlreadyStartedError} from '@temporalio/client';
import {eventSchema} from '../../packages/contracts/index.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const taskWorkflowId=(organizationId,taskRef)=>'bt-task-'+createHash('sha256').update(JSON.stringify([organizationId.toLowerCase(),taskRef.toLowerCase()])).digest('hex');
/** Called by authenticated outbox relay. Source command is resolved by tenant-bound worker activity. */
export async function startGovernedTask(client,input,{taskQueue='botsteam-governed'}={}){
 const event=eventSchema.parse(input),p=event.payload;
 if(event.event_type!=='task.queued'||event.aggregate_revision!==1||Object.keys(p).sort().join(',')!=='commandRef,organizationId,taskRef'||p.organizationId!==event.organization_id||p.taskRef!==event.aggregate_id||typeof p.commandRef!=='string'||!uuid.test(p.commandRef)||typeof taskQueue!=='string'||!taskQueue.trim())throw Error('invalid task queued event');
 const workflowId=taskWorkflowId(event.organization_id,event.aggregate_id);
 try{await client.workflow.start('governedTask',{workflowId,taskQueue,workflowIdReusePolicy:'REJECT_DUPLICATE',workflowIdConflictPolicy:'FAIL',args:[{organizationId:event.organization_id.toLowerCase(),taskRef:event.aggregate_id.toLowerCase(),commandRef:p.commandRef.toLowerCase()}]});return {accepted:true,duplicate:false,workflowId,organizationId:event.organization_id.toLowerCase(),taskRef:event.aggregate_id.toLowerCase()};}
 catch(error){if(error instanceof WorkflowExecutionAlreadyStartedError&&error.workflowId===workflowId)return {accepted:true,duplicate:true,workflowId,organizationId:event.organization_id.toLowerCase(),taskRef:event.aggregate_id.toLowerCase()};throw error;}
}
