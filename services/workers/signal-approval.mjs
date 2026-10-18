import {eventSchema} from '../../packages/contracts/index.mjs';
import {taskWorkflowId} from './start-task.mjs';
/** Trusted central approval outbox only. Signals wake a workflow; an authoritative activity resolves the actual decision. */
export async function signalApprovalDecision(client,input){
 const event=eventSchema.parse(input),p=event.payload;
 if(event.event_type!=='approval.decided'||Object.keys(p).sort().join(',')!=='approvalRef,decisionRef,organizationId,taskRef'||p.organizationId!==event.organization_id||p.taskRef!==event.aggregate_id||[p.approvalRef,p.decisionRef].some(v=>typeof v!=='string'||!v.trim()))throw Error('invalid approval decided event');
 const workflowId=taskWorkflowId(event.organization_id,event.aggregate_id);
 // Missing/closed workflow and transport failures propagate: the outbox must remain pending.
 await client.workflow.getHandle(workflowId).signal('approvalDecision',{approvalRef:p.approvalRef,decisionRef:p.decisionRef});
 return {accepted:true,eventId:event.event_id,workflowId,organizationId:event.organization_id,taskRef:event.aggregate_id,approvalRef:p.approvalRef,decisionRef:p.decisionRef};
}
