import {randomUUID} from 'node:crypto';
import {freezeIntent} from '../policy/index.mjs';
import {eventSchema} from '../contracts/index.mjs';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
/** Apply after foundation, task and control migrations, using migration credentials. */
export const workerApprovalsMigration=`
ALTER TABLE botsteam.approval_decisions ADD UNIQUE(organization_id,id);
CREATE TABLE botsteam.worker_task_intents(organization_id uuid NOT NULL,task_id uuid NOT NULL,intent_id uuid NOT NULL,PRIMARY KEY(organization_id,task_id),UNIQUE(organization_id,intent_id),FOREIGN KEY(organization_id,task_id) REFERENCES bt_tasks(organization_id,id),FOREIGN KEY(organization_id,intent_id) REFERENCES botsteam.intents(organization_id,id));
CREATE TRIGGER worker_link_immutable BEFORE UPDATE OR DELETE ON botsteam.worker_task_intents FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
CREATE TABLE botsteam.worker_approval_outbox(event_id uuid PRIMARY KEY,organization_id uuid NOT NULL,task_id uuid NOT NULL,decision_id uuid NOT NULL,payload jsonb NOT NULL,published_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(organization_id,task_id) REFERENCES botsteam.worker_task_intents(organization_id,task_id),FOREIGN KEY(organization_id,decision_id) REFERENCES botsteam.approval_decisions(organization_id,id),UNIQUE(organization_id,decision_id));
ALTER TABLE botsteam.worker_task_intents ENABLE ROW LEVEL SECURITY;ALTER TABLE botsteam.worker_task_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY worker_link_tenant ON botsteam.worker_task_intents USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE botsteam.worker_approval_outbox ENABLE ROW LEVEL SECURITY;ALTER TABLE botsteam.worker_approval_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY worker_approval_tenant ON botsteam.worker_approval_outbox USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);`;
const unavailable=()=>{throw Error('Worker approval unavailable');};
const tenant=async(tx,org)=>tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);
/** Server planner only: references must come from its persisted command/task and newly persisted intent. */
export async function linkTaskIntent(tx,{org,task,intent}){
 await tenant(tx,org);
 const row=(await tx.query('SELECT t.id FROM bt_tasks t JOIN botsteam.intents i ON i.organization_id=t.organization_id AND i.created_by=t.actor_id WHERE t.organization_id=$1 AND t.id=$2 AND i.id=$3',[org,task,intent])).rows[0];if(!row)unavailable();
 await tx.query('INSERT INTO botsteam.worker_task_intents(organization_id,task_id,intent_id) VALUES($1,$2,$3) ON CONFLICT(organization_id,task_id) DO NOTHING',[org,task,intent]);
 const link=(await tx.query('SELECT intent_id FROM botsteam.worker_task_intents WHERE organization_id=$1 AND task_id=$2',[org,task])).rows[0];if(link?.intent_id!==intent)unavailable();return {organizationId:org,taskRef:task,approvalRef:intent};
}
const lookup=`SELECT t.actor_id,t.revision,c.correlation_id,c.id AS command_id,i.snapshot,i.digest,i.canonical_bytes,d.id AS decision_id,d.actor_id AS approver_id,d.decision,d.digest AS decision_digest,d.created_at AS decided_at FROM botsteam.worker_task_intents l JOIN bt_tasks t ON t.organization_id=l.organization_id AND t.id=l.task_id JOIN bt_task_commands c ON c.organization_id=t.organization_id AND c.id=t.command_id JOIN botsteam.intents i ON i.organization_id=l.organization_id AND i.id=l.intent_id JOIN botsteam.approval_decisions d ON d.organization_id=i.organization_id AND d.intent_id=i.id WHERE l.organization_id=$1 AND l.task_id=$2 AND l.intent_id=$3 AND d.id=$4`;
function binding(row,org,intent){if(!row)unavailable();const frozen=freezeIntent(row.snapshot);if(frozen.bytes!==row.canonical_bytes||frozen.digest!==row.digest||row.decision_digest!==row.digest||row.snapshot.tenant!==org||row.snapshot.intent_id!==intent)unavailable();return {organizationId:org,digest:row.digest,toolVersion:row.snapshot.tool_version,schemaVersion:row.snapshot.tool_input_schema_hash,connectorVersion:row.snapshot.connector_version,policyVersion:row.snapshot.policy_version,expiresAt:Date.parse(row.snapshot.expiry)};}
/** Called in the same transaction immediately after persisting the authenticated decision. No workflow start or effect here. */
export async function appendApprovalDecisionEvent(tx,{org,task,intent,decision}){
 await tenant(tx,org);const row=(await tx.query(lookup,[org,task,intent,decision])).rows[0];binding(row,org,intent);
 const at=new Date(row.decided_at).toISOString();const event=eventSchema.parse({event_id:randomUUID(),event_type:'approval.decided',schema_version:1,organization_id:org,aggregate_id:task,aggregate_revision:row.revision,occurred_at:at,received_at:at,actor_ref:row.approver_id,correlation_id:row.correlation_id,causation_id:decision,payload:{organizationId:org,taskRef:task,approvalRef:intent,decisionRef:decision},evidence_refs:[]});
 await tx.query('INSERT INTO botsteam.worker_approval_outbox(event_id,organization_id,task_id,decision_id,payload) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,decision_id) DO NOTHING',[event.event_id,org,task,decision,JSON.stringify(event)]);
 return (await tx.query('SELECT payload FROM botsteam.worker_approval_outbox WHERE organization_id=$1 AND task_id=$2 AND decision_id=$3',[org,task,decision])).rows[0]?.payload??unavailable();
}
/** Worker composition only. This validates a wakeup; dispatch still must consume approval and recheck policy atomically. */
export function createWorkerApprovalResolver(db,{clock=()=>new Date()}={}){const database=transactionalDatabase(db);return async function resolve({organizationId,taskRef,actorId,approvalRef,decisionRef}){return database.transaction(async tx=>{
 await tenant(tx,organizationId);const row=(await tx.query(lookup,[organizationId,taskRef,approvalRef,decisionRef])).rows[0];const result=binding(row,organizationId,approvalRef);if(row.actor_id!==actorId)unavailable();
 if(row.decision==='denied')return {...result,approved:false};
 const now=clock().getTime();if(!Number.isFinite(now)||result.expiresAt<=now)unavailable();
 const approved=(await tx.query('SELECT a.id FROM botsteam.approvals a WHERE a.organization_id=$1 AND a.intent_id=$2 AND a.approver_id=$3 AND a.expires_at>$4 AND NOT EXISTS(SELECT 1 FROM botsteam.approval_consumptions c WHERE c.organization_id=a.organization_id AND c.approval_id=a.id)',[organizationId,approvalRef,row.approver_id,new Date(now)])).rows;
 if(approved.length!==1)unavailable();return {...result,approved:true};
 });};}
