import {transactionalDatabase} from '../../services/api/transaction.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const exportRetentionMigration=readFileSync(new URL('./004_export_retention.sql',import.meta.url),'utf8');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
/** Trusted scheduler only; never expose this capability to customer request bodies.
 * delete(key) must target the private export bucket and be idempotent, including missing objects.
 * A committed pending record is the durable retry ledger. Source personal records are never removed.
 */
export function createExportRetentionCleanup({db,objectStore,now=()=>new Date()}){
 if(!db||typeof objectStore?.delete!=='function'||typeof now!=='function')throw Error('Invalid export cleanup configuration');
 const database=transactionalDatabase(db);
 const scoped=(organizationId,fn)=>database.transaction(async c=>{await c.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);return fn(c);});

 const audit=(c,organizationId,actorId,action,requestId)=>c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,1)',[randomUUID(),organizationId,actorId,action,requestId]);
 return async function cleanup({organizationId,actorId,expiredBefore,limit}={}){
  const clock=now(),current=clock instanceof Date?clock.getTime():NaN,cutoff=typeof expiredBefore==='string'?Date.parse(expiredBefore):NaN;
  if(!uuid(organizationId)||!uuid(actorId)||!Number.isFinite(current)||!Number.isFinite(cutoff)||cutoff>current||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('invalid_export_cleanup_bounds');
  const rows=await scoped(organizationId,async c=>{
   const selected=(await c.query("SELECT id,request_id,object_key,cleanup_status FROM botsteam.personal_data_artifacts WHERE organization_id=$1 AND expires_at<=$2 AND cleanup_status IN ('active','pending') ORDER BY expires_at,id LIMIT $3 FOR UPDATE SKIP LOCKED",[organizationId,new Date(cutoff).toISOString(),limit])).rows;
   for(const row of selected){
    // Reject corrupted keys before granting the deletion adapter any storage authority.
    if(row.object_key!==`personal-data/${organizationId}/${row.id}`)throw Error('invalid_export_object_key');
    await c.query("UPDATE botsteam.personal_data_artifacts SET cleanup_status='pending',revoked_at=COALESCE(revoked_at,$3),consumed_at=COALESCE(consumed_at,$3),cleanup_attempts=cleanup_attempts+1 WHERE organization_id=$1 AND id=$2",[organizationId,row.id,new Date(current).toISOString()]);
    await audit(c,organizationId,actorId,row.cleanup_status==='active'?'personal_data.export_expired':'personal_data.export_cleanup_retry',row.request_id);
   }
   return selected;
  });
  const result={selected:rows.length,deleted:0,pending:0};
  for(const row of rows){
   try{
    await objectStore.delete(row.object_key);
    await scoped(organizationId,async c=>{
     const updated=await c.query("UPDATE botsteam.personal_data_artifacts SET cleanup_status='deleted',deleted_at=$3 WHERE organization_id=$1 AND id=$2 AND cleanup_status='pending' RETURNING id",[organizationId,row.id,new Date(current).toISOString()]);
     if(updated.rows.length)await audit(c,organizationId,actorId,'personal_data.export_artifact_deleted',row.request_id);
    });result.deleted++;
   }catch{result.pending++;} // No exception contents or private storage keys enter diagnostics.
  }
  return result;
 };
}
