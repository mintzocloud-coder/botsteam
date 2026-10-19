import {transactionalDatabase} from '../api/transaction.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** syncSchedule must enforce monotonically increasing revisions at Temporal (CAS).
 * No transaction or row lock spans network I/O. A current-revision receipt ACKs only
 * the selected intent; concurrent projection changes leave it pending for retry.
 */
export function createRoutineRelay({db,syncSchedule}){
 if(typeof syncSchedule!=='function')throw Error('Temporal schedule adapter required');
 const database=transactionalDatabase(db);
 const scope=(org,work)=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);return work(tx);});
 return async function relay(p,{limit=20}={}){
 if(!uuid.test(p?.organization_id)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid routine relay scope/limit');
 const organizationId=p.organization_id.toLowerCase();
 const pending=await scope(organizationId,async tx=>(await tx.query('SELECT * FROM bt_workspace_routine_outbox WHERE organization_id=$1 AND published_at IS NULL ORDER BY routine_id,revision LIMIT $2',[organizationId,limit])).rows);
 let published=0;
 for(const entry of pending){
  if(entry.organization_id!==organizationId||!uuid.test(entry.routine_id))throw Error('Routine outbox scope mismatch');
  const row=await scope(organizationId,async tx=>(await tx.query('SELECT * FROM bt_workspace_routines WHERE organization_id=$1 AND id=$2',[organizationId,entry.routine_id])).rows[0]);
  if(!row||row.organization_id!==organizationId||row.mode!=='read-only'||!Number.isSafeInteger(row.revision)||row.revision<entry.revision)throw Error('Routine missing or invalid revision');
  const receipt=await syncSchedule({organizationId,routineId:row.id,revision:row.revision,timezone:row.time_zone,cron:row.schedule,paused:!row.enabled,mode:'read-only',objective:row.objective});
  if(receipt?.accepted!==true||receipt.organizationId!==organizationId||receipt.routineId!==row.id||receipt.revision!==row.revision)throw Error('Invalid routine scheduling receipt');
  published+=await scope(organizationId,async tx=>{
   const current=(await tx.query('SELECT revision FROM bt_workspace_routines WHERE organization_id=$1 AND id=$2 FOR SHARE',[organizationId,row.id])).rows[0];
   if(current?.revision!==row.revision)return 0;
   return (await tx.query('UPDATE bt_workspace_routine_outbox SET published_at=COALESCE(published_at,now()) WHERE organization_id=$1 AND id=$2 AND routine_id=$3 AND revision=$4 RETURNING id',[organizationId,entry.id,row.id,entry.revision])).rows.length;
  });
 }
 return {published};
 };
}
