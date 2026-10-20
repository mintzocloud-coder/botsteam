import {transactionalDatabase} from '../../services/api/transaction.mjs';
import {readEntitlementsInTransaction} from '../billing/index.mjs';
/** Apply after task/control/workforce migrations. Historical transitions are never inferred. */
export const taskControlsMigration=`
CREATE TABLE bt_task_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,organization_id uuid NOT NULL,task_id uuid NOT NULL,revision integer NOT NULL,state text NOT NULL,evidence_refs jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,task_id,revision),FOREIGN KEY(organization_id,task_id) REFERENCES bt_tasks(organization_id,id));
ALTER TABLE bt_task_history ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_task_history FORCE ROW LEVEL SECURITY;
CREATE POLICY task_history_tenant ON bt_task_history USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE FUNCTION bt_record_task_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO bt_task_history(organization_id,task_id,revision,state,evidence_refs) VALUES(NEW.organization_id,NEW.id,NEW.revision,NEW.state,NEW.evidence_refs);RETURN NEW;END $$;
CREATE TRIGGER task_history_record AFTER INSERT OR UPDATE OF revision ON bt_tasks FOR EACH ROW EXECUTE FUNCTION bt_record_task_history();
CREATE TRIGGER task_history_immutable BEFORE UPDATE OR DELETE ON bt_task_history FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
`;
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
/** Queued-only local cancellation. Never cancels a running workflow or retries an uncertain effect. */
export function createTaskControlsHandler({db,resolvePrincipal,clock=()=>new Date()}){
 const database=transactionalDatabase(db);
 return async request=>{try{
  const match=/^\/api\/v1\/work-center\/([^/]+)\/(history|cancel)$/.exec(new URL(request.url).pathname);if(!match||!uuid(match[1]))fail(404,'Task control not found');
  const action=match[2];if(request.method!==(action==='history'?'GET':'POST'))fail(405,'Method not allowed');
  const p=await resolvePrincipal(request);if(!uuid(p?.organization_id)||!uuid(p?.user_id))fail(401,'Authentication required');
  let body;if(action==='cancel'){body=await request.json();if(!body||Object.keys(body).join(',')!=='expectedRevision'||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1)fail(422,'Exact task revision required');}
  const data=await database.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
   const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[p.organization_id,p.user_id])).rows[0];
   if(!member||!(await readEntitlementsInTransaction(tx,p.organization_id)).productRights.includes('ai-staff'))fail(403,'Current task access denied');
   const task=(await tx.query('SELECT id,actor_id,state,revision,evidence_refs FROM bt_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE',[p.organization_id,match[1]])).rows[0];if(!task)fail(404,'Task not found');
   if(action==='history')return {taskRef:task.id,currentRevision:task.revision,events:(await tx.query('SELECT revision,state,evidence_refs,recorded_at FROM bt_task_history WHERE organization_id=$1 AND task_id=$2 ORDER BY revision',[p.organization_id,task.id])).rows};
   if(!['owner','admin','member'].includes(member.role)||task.actor_id!==p.user_id&&!['owner','admin'].includes(member.role))fail(403,'Task cancellation denied');
   if(task.revision!==body.expectedRevision)fail(409,'Task changed. Refresh and review its current revision.');
   if(task.state!=='queued')fail(409,'Only queued work can be cancelled here.');
   const queued=(await tx.query("SELECT event_id,published_at FROM bt_task_outbox WHERE organization_id=$1 AND task_id=$2 AND event_type='task.queued' FOR UPDATE",[p.organization_id,task.id])).rows;
   if(queued.length!==1||queued[0].published_at)fail(409,'Task was dispatched or its dispatch status is unavailable.');
   const linked=(await tx.query('SELECT task_id FROM botsteam.worker_task_intents WHERE organization_id=$1 AND task_id=$2 UNION ALL SELECT task_id FROM bt_workforce_delegations WHERE organization_id=$1 AND task_id=$2',[p.organization_id,task.id])).rows;
   if(linked.length)fail(409,'Task has execution or delegation records and cannot be cancelled here.');
   const row=(await tx.query("UPDATE bt_tasks SET state='cancelled',revision=revision+1,result=$3 WHERE organization_id=$1 AND id=$2 RETURNING id,state,revision,evidence_refs",[p.organization_id,task.id,JSON.stringify({kind:'customer-cancelled',external_effect:false})])).rows[0];
   // Retire the original queue event atomically. A relay that already read it is
   // harmless only because planBounded rechecks cancelled state before execution.
   await tx.query('UPDATE bt_task_outbox SET published_at=now() WHERE organization_id=$1 AND event_id=$2',[p.organization_id,queued[0].event_id]);
   return row;
  });return Response.json({data,observed_at:clock().toISOString()},{headers:{'cache-control':'no-store'}});
 }catch(error){return Response.json({error:{message:error.status?error.message:'Task control unavailable'}},{status:error.status??503});}};
}
