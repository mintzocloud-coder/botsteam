import {relayTasks} from '../api/outbox.mjs';
import {startGovernedTask} from './start-task.mjs';
import {signalApprovalDecision} from './signal-approval.mjs';
import {createApprovalRelay} from './approval-relay.mjs';
import {createDelegationDispatch} from './delegation-dispatch.mjs';
import {createRelayHost} from './relay-host.mjs';
/** Trusted server composition. No tenant discovery or credential defaults. */
export function createWorkerRelayService({db,client,taskRepository,listOrganizations,assertRuntimeAllowed,taskQueue='botsteam-governed',intervalMs=1000}){
 if(typeof assertRuntimeAllowed!=='function'||typeof taskRepository?.pendingOutbox!=='function'||typeof taskRepository?.ackOutbox!=='function'||typeof client?.workflow?.start!=='function'||typeof client?.workflow?.getHandle!=='function')throw Error('Worker relay authority, repository and Temporal client required');
 const gate=async(organizationId,jobId)=>{const result=await assertRuntimeAllowed({organizationId,jobId});if(result===false||result?.allowed===false)throw Error('Runtime contained');};
 const tasks=principal=>relayTasks(taskRepository,principal,async event=>{await gate(event.organization_id,event.aggregate_id);return startGovernedTask(client,event,{taskQueue});});
 const approvals=createApprovalRelay({db,signal:async event=>{await gate(event.organization_id,event.aggregate_id);return signalApprovalDecision(client,event);}});
 const delegations=createDelegationDispatch({db,client,assertRuntimeAllowed,taskQueue});
 return createRelayHost({listOrganizations,relays:{tasks,approvals,delegations},intervalMs});
}
