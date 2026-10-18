import {transactionalDatabase} from '../api/transaction.mjs';
import {eventSchema} from '../../packages/contracts/index.mjs';
import {signalApprovalDecision} from './signal-approval.mjs';
import {taskWorkflowId} from './start-task.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scope=async(tx,org)=>tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);
/** Internal tenant-scoped relay. A crash after signal before ACK repeats the same wakeup; resolution remains authoritative.
 * No transaction/row lock is held during Temporal I/O. Concurrent relays can duplicate signals safely.
 */
export function createApprovalRelay({db,client,signal}){
 const database=transactionalDatabase(db),send=signal??(client?(event=>signalApprovalDecision(client,event)):undefined);
 if(typeof send!=='function')throw Error('Approval signal adapter required');
 return async function relay(principal,{limit=20}={}){
 const org=principal?.organization_id;if(typeof org!=='string'||!uuid.test(org)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid approval relay scope/limit');
 const organizationId=org.toLowerCase();
 const rows=await database.transaction(async tx=>{await scope(tx,organizationId);return (await tx.query('SELECT o.*,l.intent_id,d.intent_id AS decision_intent FROM botsteam.worker_approval_outbox o LEFT JOIN botsteam.worker_task_intents l ON l.organization_id=o.organization_id AND l.task_id=o.task_id LEFT JOIN botsteam.approval_decisions d ON d.organization_id=o.organization_id AND d.id=o.decision_id WHERE o.organization_id=$1 AND o.published_at IS NULL ORDER BY o.created_at,o.event_id LIMIT $2',[organizationId,limit])).rows;});
 let accepted=0;
 for(const row of rows){const event=eventSchema.parse(row.payload),p=event.payload;
 if(event.event_type!=='approval.decided'||event.event_id!==row.event_id||event.organization_id!==organizationId||row.organization_id!==organizationId||event.aggregate_id!==row.task_id||Object.keys(p).sort().join(',')!=='approvalRef,decisionRef,organizationId,taskRef'||p.organizationId!==organizationId||p.taskRef!==row.task_id||p.approvalRef!==row.intent_id||p.approvalRef!==row.decision_intent||p.decisionRef!==row.decision_id)throw Error('Approval outbox scope mismatch');
 const receipt=await send(event);
 if(receipt?.accepted!==true||receipt.eventId!==event.event_id||receipt.organizationId!==organizationId||receipt.taskRef!==row.task_id||receipt.approvalRef!==p.approvalRef||receipt.decisionRef!==p.decisionRef||receipt.workflowId!==taskWorkflowId(organizationId,row.task_id))throw Error('Invalid approval signal receipt');
 await database.transaction(async tx=>{await scope(tx,organizationId);const ack=await tx.query('UPDATE botsteam.worker_approval_outbox SET published_at=COALESCE(published_at,now()) WHERE organization_id=$1 AND event_id=$2 AND task_id=$3 AND decision_id=$4 AND payload=$5::jsonb RETURNING event_id',[organizationId,event.event_id,row.task_id,row.decision_id,JSON.stringify(event)]);if(ack.rows.length!==1)throw Error('Approval outbox acknowledgement conflict');});accepted++;
 }
 return {accepted};
 };
}
