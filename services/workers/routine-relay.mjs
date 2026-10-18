import {transactionalDatabase} from '../api/transaction.mjs';
/** Replayable transactional outbox relay; syncSchedule must idempotently upsert by organization/routine ID.
 * Only Temporal owns recurrence. A failed schedule operation leaves the row pending for reconciliation.
 */
export function createRoutineRelay({db,syncSchedule}){
 if(typeof syncSchedule!=='function')throw Error('Temporal schedule adapter required');
 const database=transactionalDatabase(db);
 return async function relay(p){return database.transaction(async tx=>{
 await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
 const pending=(await tx.query('SELECT * FROM bt_workspace_routine_outbox WHERE organization_id=$1 AND published_at IS NULL ORDER BY routine_id,revision FOR UPDATE SKIP LOCKED LIMIT 20',[p.organization_id])).rows;
 for(const entry of pending){const row=(await tx.query('SELECT * FROM bt_workspace_routines WHERE organization_id=$1 AND id=$2',[p.organization_id,entry.routine_id])).rows[0];if(!row)throw Error('Routine missing');
 // Latest projection wins; syncSchedule must not execute observations itself.
 await syncSchedule({organizationId:p.organization_id,routineId:row.id,revision:row.revision,timezone:row.time_zone,cron:row.schedule,paused:!row.enabled,mode:'read-only',objective:row.objective});
 await tx.query('UPDATE bt_workspace_routine_outbox SET published_at=now() WHERE organization_id=$1 AND id=$2',[p.organization_id,entry.id]);}
 return {published:pending.length};});};
}
