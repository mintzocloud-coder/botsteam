import {randomUUID,randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const hash=b=>createHash('sha256').update(b).digest('hex');
const validMedia=(b,m)=>m==='audio/webm'?b.subarray(0,4).equals(Buffer.from([26,69,223,163])):m==='audio/ogg'?b.subarray(0,4).toString()==='OggS':m==='audio/mp4'&&b.length>=12&&b.subarray(4,8).toString()==='ftyp';
/** Server private storage and trusted actual-media inspector required. put must honor cancellation and settle after irrevocable abort. */
export function createVoiceAudioStore({db,objectStore,encryptionKey,inspectAudio,now=()=>new Date(),ttlMs=3600000,uploadTimeoutMs=30000,operationTimeoutMs=45000,maxConcurrentUploads=2}){
 const database=transactionalDatabase(db);
 if(!Number.isSafeInteger(ttlMs)||ttlMs<1||ttlMs>86400000||!Number.isSafeInteger(uploadTimeoutMs)||uploadTimeoutMs<1||uploadTimeoutMs>60000)throw Error('Invalid voice storage limits');
 if(!Number.isSafeInteger(operationTimeoutMs)||operationTimeoutMs<1||operationTimeoutMs>120000||!Number.isSafeInteger(maxConcurrentUploads)||maxConcurrentUploads<1||maxConcurrentUploads>16)throw Error('Invalid voice operation limits');
 let uploads=0;
 const scope=(p,fn)=>{if(!uuid(p?.organization_id)||!uuid(p?.user_id))fail(401,'VOICE_AUTH_REQUIRED');return database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);if(!(await tx.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[p.organization_id,p.user_id])).rows.length)fail(403,'VOICE_MEMBERSHIP_DENIED');return fn(tx);});};
 const configured=()=>{if(typeof objectStore?.put!=='function'||typeof objectStore?.get!=='function'||!Buffer.isBuffer(encryptionKey)||encryptionKey.length!==32)fail(503,'VOICE_PRIVATE_STORAGE_UNAVAILABLE');};
 const current=async(tx,p,id,revision)=>{const r=(await tx.query('SELECT * FROM bt_voice_sessions WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[p.organization_id,p.user_id,id])).rows[0];if(!r)fail(404,'VOICE_SESSION_UNAVAILABLE');if(['cancelled','linked'].includes(r.state)||revision!==undefined&&revision!==r.revision)fail(409,'VOICE_SESSION_CHANGED');return r;};
 async function uploadInner(p,{sessionId,revision,microphoneConsent,mime,bytes,signal}){
  configured();if(typeof inspectAudio!=='function')fail(503,'VOICE_INSPECTOR_UNAVAILABLE');
  if(!uuid(sessionId)||!Number.isSafeInteger(revision)||revision<1||microphoneConsent!==true)fail(422,'VOICE_EXACT_CONSENT_REQUIRED');
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>5242880||!validMedia(bytes,mime))fail(422,'VOICE_MEDIA_REJECTED');
  await scope(p,tx=>current(tx,p,sessionId,revision));signal?.throwIfAborted();
  const proof=await inspectAudio({bytes:Buffer.from(bytes),mime,signal});signal?.throwIfAborted();
  if(proof?.clean!==true||proof.mime!==mime||!Number.isSafeInteger(proof.durationMs)||proof.durationMs<1||proof.durationMs>60000||!['fixture','scanner-verified'].includes(proof.evidenceLevel))fail(422,'VOICE_MEDIA_NOT_VERIFIED');
  const id=randomUUID(),key=`voice-audio/${p.organization_id}/${id}`,sha=hash(bytes),expires=new Date(now().getTime()+ttlMs),nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey,nonce);cipher.setAAD(Buffer.from(`${p.organization_id}:${p.user_id}:${sessionId}:${id}`));const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]),encrypted=Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]);
  await scope(p,async tx=>{await current(tx,p,sessionId,revision);await tx.query("INSERT INTO bt_voice_audio(id,organization_id,actor_id,session_id,object_key,mime,sha256,byte_length,duration_ms,evidence_level,state,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'preparing',$11)",[id,p.organization_id,p.user_id,sessionId,key,mime,sha,bytes.length,proof.durationMs,proof.evidenceLevel,expires.toISOString()]);});
  return scope(p,async tx=>{await current(tx,p,sessionId,revision);const row=(await tx.query('SELECT state,expires_at FROM bt_voice_audio WHERE organization_id=$1 AND id=$2 FOR UPDATE',[p.organization_id,id])).rows[0];if(row.state!=='preparing'||new Date(row.expires_at)<=now())fail(409,'VOICE_AUDIO_EXPIRED');
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),uploadTimeoutMs),cancel=()=>abort.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)abort.abort();try{abort.signal.throwIfAborted();await objectStore.put(key,encrypted,{signal:abort.signal,deadline:new Date(Date.now()+uploadTimeoutMs)});abort.signal.throwIfAborted();}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
   if(new Date(row.expires_at)<=now())fail(409,'VOICE_AUDIO_EXPIRED');await tx.query("UPDATE bt_voice_audio SET state='ready' WHERE organization_id=$1 AND id=$2",[p.organization_id,id]);const updated=(await tx.query('UPDATE bt_voice_sessions SET audio_ref=$4,revision=revision+1 WHERE organization_id=$1 AND actor_id=$2 AND id=$3 RETURNING revision',[p.organization_id,p.user_id,sessionId,'voice-audio:'+id])).rows[0];return {audio_ref:'voice-audio:'+id,session_revision:updated.revision,evidence_level:proof.evidenceLevel};});
 }
 async function upload(p,input){
  if(uploads>=maxConcurrentUploads)fail(429,'VOICE_UPLOAD_BUSY');uploads++;
  const controller=new AbortController(),cancel=()=>controller.abort(),signal=input?.signal;
  const cancelled=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Object.assign(Error('VOICE_UPLOAD_CANCELLED'),{status:408,code:'VOICE_UPLOAD_CANCELLED'})),{once:true}));
  const timer=setTimeout(cancel,operationTimeoutMs);timer.unref?.();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  const running=Promise.resolve().then(()=>uploadInner(p,{...input,signal:controller.signal}));
  const settled=()=>{uploads--;clearTimeout(timer);signal?.removeEventListener('abort',cancel);};running.then(settled,settled);
  return Promise.race([running,cancelled]);
 }
 const find=async(tx,p,ref,sessionId)=>{const id=typeof ref==='string'&&ref.startsWith('voice-audio:')?ref.slice(12):null;if(!uuid(id)||!uuid(sessionId))return null;return (await tx.query("SELECT a.* FROM bt_voice_audio a JOIN bt_voice_sessions s ON s.organization_id=a.organization_id AND s.id=a.session_id AND s.actor_id=a.actor_id WHERE a.organization_id=$1 AND a.actor_id=$2 AND a.id=$3 AND a.session_id=$4 AND a.state='ready' AND a.expires_at>$5 AND s.state NOT IN ('cancelled','linked')",[p.organization_id,p.user_id,id,sessionId,now().toISOString()])).rows[0]??null;};
 async function authorize(p,ref,{sessionId,client}={}){return client?Boolean(await find(client,p,ref,sessionId)):scope(p,async tx=>Boolean(await find(tx,p,ref,sessionId)));}
 async function read(p,ref,{sessionId}={}){configured();const r=await scope(p,tx=>find(tx,p,ref,sessionId));if(!r)fail(403,'VOICE_AUDIO_DENIED');const encrypted=Buffer.from(await objectStore.get(r.object_key)),decipher=createDecipheriv('aes-256-gcm',encryptionKey,encrypted.subarray(0,12));decipher.setAuthTag(encrypted.subarray(12,28));decipher.setAAD(Buffer.from(`${p.organization_id}:${p.user_id}:${sessionId}:${r.id}`));const bytes=Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]);if(bytes.length!==r.byte_length||hash(bytes)!==r.sha256)fail(503,'VOICE_AUDIO_INTEGRITY_FAILURE');if(!await authorize(p,ref,{sessionId}))fail(403,'VOICE_AUDIO_DENIED');return {bytes,mime:r.mime,duration_ms:r.duration_ms,evidence_level:r.evidence_level};}
 // Trusted retention worker only; never expose this capability as a customer HTTP action.
 async function cleanupExpired({organizationId,limit=20}={}){
  if(!uuid(organizationId)||!Number.isSafeInteger(limit)||limit<1||limit>100||typeof objectStore?.delete!=='function')throw Error('Bounded private audio cleanup adapter required');
  const tenant=fn=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);return fn(tx);});
  const rows=await tenant(async tx=>{const selected=(await tx.query("SELECT id,object_key FROM bt_voice_audio WHERE organization_id=$1 AND expires_at<=$2 AND state<>'purged' ORDER BY expires_at,id LIMIT $3 FOR UPDATE SKIP LOCKED",[organizationId,now().toISOString(),limit])).rows;for(const r of selected)await tx.query("UPDATE bt_voice_audio SET state='expired' WHERE organization_id=$1 AND id=$2 AND state IN ('preparing','ready')",[organizationId,r.id]);return selected;});
  let purged=0,pending=0;for(const r of rows){try{await objectStore.delete(r.object_key);const n=await tenant(async tx=>(await tx.query("UPDATE bt_voice_audio SET state='purged' WHERE organization_id=$1 AND id=$2 AND object_key=$3 AND state='expired' RETURNING id",[organizationId,r.id,r.object_key])).rows.length);purged+=n;}catch{pending++;}}
  return {selected:rows.length,purged,pending};
 }
 return {upload,authorize,read,cleanupExpired};
}
