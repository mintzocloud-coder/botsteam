import {eventSchema} from '../../packages/contracts/index.mjs';
/** At-least-once relay: Temporal's deterministic workflow ID owns start deduplication.
 * A crash after start before ACK retries the SAME persisted event, never a new job.
 * This method is internal; caller principal must come from the worker's tenant scope.
 */
export async function relayTasks(repository,principal,start,{limit=20}={}){
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid outbox limit');
 const rows=await repository.pendingOutbox(principal,limit);let count=0;
 for(const row of rows){const event=eventSchema.parse(row.payload);if(event.organization_id.toLowerCase()!==principal.organization_id.toLowerCase()||event.event_type!=='task.queued')throw Error('Outbox scope mismatch');
 const receipt=await start(event);
 if(receipt?.accepted!==true||receipt.organizationId?.toLowerCase()!==event.organization_id.toLowerCase()||receipt.taskRef?.toLowerCase()!==event.aggregate_id.toLowerCase()||typeof receipt.workflowId!=='string'||!receipt.workflowId)throw Error('Invalid workflow receipt');
 await repository.ackOutbox(principal,event.event_id);count++;
 }
 return {accepted:count};
}
