import {transactionalDatabase} from '../../services/api/transaction.mjs';
import {randomUUID,randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const exportMaterializationMigration=readFileSync(new URL('./005_export_materialization.sql',import.meta.url),'utf8');
export const dataControlMigration=readFileSync(new URL('./003_data_control.sql',import.meta.url),'utf8');
const fail=(status,code)=>{throw Object.assign(new Error(code),{status,code});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
/** Server-only processor. Principals must come from authenticated server context.
 * objectStore.put(key,ciphertext) / get(key) must use a private durable bucket.
 * put must honor its AbortSignal deadline and settle only after upload completion or irrevocable cancellation.
 * encryptionKey is a server-owned 32-byte key, never a posted value. */
export function createPersonalDataControl({db,objectStore,encryptionKey,now=()=>new Date(),ttlMs=300000,maxBytes=10485760,uploadTimeoutMs=30000}){
 if(!Number.isSafeInteger(uploadTimeoutMs)||uploadTimeoutMs<1||uploadTimeoutMs>60000)throw Error('Invalid export upload timeout');
 const database=transactionalDatabase(db);
 if(!db||!Number.isSafeInteger(ttlMs)||ttlMs<1||ttlMs>3600000||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error('Invalid data control configuration');
 const adapter=()=>{if(!objectStore||typeof objectStore.put!=='function'||typeof objectStore.get!=='function'||!Buffer.isBuffer(encryptionKey)||encryptionKey.length!==32)fail(503,'private_export_storage_unavailable');};
 async function scoped(p,scope,fn){
  if(!p||!uuid(p.organization_id)||!uuid(p.user_id))fail(401,'unauthenticated');
  if(!p.scopes?.includes(scope))fail(403,'scope_denied');
  return database.transaction(async c=>{
   await c.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
   if(!(await c.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,p.user_id])).rows.length)fail(403,'membership_denied');
   return fn(c);
  });
 }
 async function materialize(p,{requestId,consent=false}={}){
  const prepared=await scoped(p,'account:data:export',async c=>{
   if(consent!==true)fail(422,'explicit_export_consent_required');if(!uuid(requestId))fail(400,'invalid_request');
   const request=(await c.query("SELECT * FROM botsteam.platform_records WHERE organization_id=$1 AND id=$2 AND kind='data_request' AND body->>'requested_by'=$3 FOR UPDATE",[p.organization_id,requestId,p.user_id])).rows[0];
   if(!request)fail(404,'request_unavailable');
   if(request.body.request_kind==='delete')return {request_id:requestId,status:'held_for_review',execution_authorized:false,required_gates:['separate_review','retention_policy','legal_hold_check','authorized_deletion_worker'],external_account_purge:false};
   if(request.body.request_kind!=='export'||request.body.status!=='held_for_review'||request.body.execution_authorized===true)fail(409,'request_not_processable');
   adapter();
   const data={};
   const columns={threads:'id,title,revision,created_at',messages:'id,thread_id,role,content,sources,cards,revision,created_at',memory:'id,content,sources,revision,created_at',notifications:'id,kind,content,read_at,revision,created_at'};
   for(const [kind,fields]of Object.entries(columns))data[kind]=(await c.query(`SELECT ${fields} FROM bt_workspace_${kind} WHERE organization_id=$1 AND actor_id=$2 ORDER BY created_at,id`,[p.organization_id,p.user_id])).rows;
   data.platform_requests=(await c.query("SELECT id,revision,body,created_at FROM botsteam.platform_records WHERE organization_id=$1 AND kind='data_request' AND body->>'requested_by'=$2 ORDER BY created_at,id",[p.organization_id,p.user_id])).rows;
   data.platform_notifications=(await c.query("SELECT id,revision,body,created_at FROM botsteam.platform_records WHERE organization_id=$1 AND kind='notification' AND body->>'user_id'=$2 ORDER BY created_at,id",[p.organization_id,p.user_id])).rows;
   const bytes=Buffer.from(JSON.stringify({schema_version:1,organization_id:p.organization_id,actor_id:p.user_id,exported_at:now().toISOString(),data}));if(bytes.length>maxBytes)fail(413,'export_limit_exceeded');
   const id=randomUUID(),objectKey=`personal-data/${p.organization_id}/${id}`,token=randomBytes(32).toString('base64url'),expiresAt=new Date(now().getTime()+ttlMs),nonce=randomBytes(12);
   const cipher=createCipheriv('aes-256-gcm',encryptionKey,nonce);cipher.setAAD(Buffer.from(`${p.organization_id}:${p.user_id}:${id}`));const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]);const encrypted=Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]);
   await c.query("INSERT INTO botsteam.personal_data_artifacts(id,organization_id,actor_id,request_id,object_key,sha256,byte_length,token_hash,expires_at,materialization_status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'preparing')",[id,p.organization_id,p.user_id,requestId,objectKey,hash(bytes),bytes.length,hash(token),expiresAt.toISOString()]);
   await c.query("UPDATE botsteam.platform_records SET revision=revision+1,body=body || $3::jsonb WHERE organization_id=$1 AND id=$2",[p.organization_id,requestId,JSON.stringify({status:'export_preparing',artifact_id:id,execution_authorized:false})]);
   await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),p.organization_id,p.user_id,'personal_data.export_preparing',requestId,request.revision+1]);
   return {id,objectKey,encrypted,token,expiresAt,sha256:hash(bytes),byteLength:bytes.length};
  });
  if(prepared.status==='held_for_review')return prepared;
  // The durable artifact/key reservation commits before storage receives ciphertext.
  // Hold its row lock across upload/finalization so cleanup cannot delete before a late put.
  return scoped(p,'account:data:export',async c=>{
   const row=(await c.query('SELECT * FROM botsteam.personal_data_artifacts WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[p.organization_id,p.user_id,prepared.id])).rows[0];
   if(!row||row.materialization_status!=='preparing'||row.cleanup_status!=='active'||row.consumed_at!==null||new Date(row.expires_at).getTime()<=now().getTime())fail(409,'export_preparation_expired');
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),uploadTimeoutMs);timer.unref?.();
   try{await objectStore.put(prepared.objectKey,prepared.encrypted,{signal:abort.signal,deadline:new Date(Date.now()+uploadTimeoutMs)});if(abort.signal.aborted)fail(503,'export_upload_timeout');}finally{clearTimeout(timer);}
   if(new Date(row.expires_at).getTime()<=now().getTime())fail(409,'export_preparation_expired');
   await c.query("UPDATE botsteam.personal_data_artifacts SET materialization_status='ready' WHERE organization_id=$1 AND id=$2",[p.organization_id,prepared.id]);
   await c.query("UPDATE botsteam.platform_records SET revision=revision+1,body=body || $3::jsonb WHERE organization_id=$1 AND id=$2",[p.organization_id,requestId,JSON.stringify({status:'export_ready',artifact_id:prepared.id,execution_authorized:false})]);
   await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,1)',[randomUUID(),p.organization_id,p.user_id,'personal_data.export_materialized',requestId]);
   return {id:prepared.id,request_id:requestId,status:'export_ready',sha256:prepared.sha256,byte_length:prepared.byteLength,expires_at:prepared.expiresAt.toISOString(),download_token:prepared.token};
  });
 }

 async function download(p,{id,token}={}){
  return scoped(p,'account:data:download',async c=>{
   adapter();if(!uuid(id)||typeof token!=='string'||token.length>256)fail(404,'download_unavailable');
   const row=(await c.query("SELECT * FROM botsteam.personal_data_artifacts WHERE organization_id=$1 AND actor_id=$2 AND id=$3 AND token_hash=$4 AND consumed_at IS NULL AND materialization_status='ready' AND cleanup_status='active' AND expires_at>$5 FOR UPDATE",[p.organization_id,p.user_id,id,hash(token),now().toISOString()])).rows[0];if(!row)fail(404,'download_unavailable');
   const encrypted=Buffer.from(await objectStore.get(row.object_key));const decipher=createDecipheriv('aes-256-gcm',encryptionKey,encrypted.subarray(0,12));decipher.setAuthTag(encrypted.subarray(12,28));decipher.setAAD(Buffer.from(`${p.organization_id}:${p.user_id}:${id}`));const bytes=Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]);if(bytes.length!==row.byte_length||hash(bytes)!==row.sha256)fail(503,'export_integrity_failure');
   await c.query('UPDATE botsteam.personal_data_artifacts SET consumed_at=$4 WHERE organization_id=$1 AND actor_id=$2 AND id=$3',[p.organization_id,p.user_id,id,now().toISOString()]);
   await c.query('INSERT INTO botsteam.platform_audit(id,organization_id,actor_id,action,resource_id,revision) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),p.organization_id,p.user_id,'personal_data.export_downloaded',row.request_id,1]);
   return {bytes,sha256:row.sha256,content_type:'application/json',filename:'personal-data.json',cache_control:'no-store'};
  });
 }
 return {materialize,download};
}
