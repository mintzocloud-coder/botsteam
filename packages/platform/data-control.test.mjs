import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createExportRetentionCleanup} from './export-retention.mjs';
import {staffMigration} from '../ai/workspace.mjs';
import {createPersonalDataControl,dataControlMigration,exportMaterializationMigration} from './data-control.mjs';
test('personal export requires consent, private storage, actor ownership, expiry and a single-use download grant',async()=>{
 const db=new PGlite();try{
 await db.exec(readFileSync(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(readFileSync(new URL('./migration.sql',import.meta.url),'utf8'));await db.exec(readFileSync(new URL('./002_account.sql',import.meta.url),'utf8'));await db.exec(staffMigration);await db.exec(dataControlMigration);await db.exec(readFileSync(new URL('./004_export_retention.sql',import.meta.url),'utf8'));await db.exec(exportMaterializationMigration);
 const org=randomUUID(),actor=randomUUID(),other=randomUUID();await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[org,actor]);for(const id of [actor,other])await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,'member',$1)",[id,org]);
 const principal={organization_id:org,user_id:actor,scopes:['account:data:export','account:data:download']};
 const addRequest=async(kind='export',user=actor)=>{const id=randomUUID();await db.query("INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,'data_request',$3,$4)",[id,org,JSON.stringify({request_kind:kind,requested_by:user,status:'held_for_review',execution_authorized:false}),user]);return id;};
 const thread=randomUUID();await db.query('INSERT INTO bt_workspace_threads(id,organization_id,actor_id,title) VALUES($1,$2,$3,$4)',[thread,org,actor,'Own thread']);for(const [user,content]of [[actor,'PRIVATE OWN CONTENT'],[other,'OTHER ACTOR SECRET']]){await db.query("INSERT INTO bt_workspace_messages(id,organization_id,actor_id,thread_id,role,content) VALUES($1,$2,$3,$4,'user',$5)",[randomUUID(),org,user,thread,content]);await db.query('INSERT INTO bt_workspace_memory(id,organization_id,actor_id,content,sources) VALUES($1,$2,$3,$4,$5)',[randomUUID(),org,user,content,'[]']);}
 const requestId=await addRequest(),objects=new Map(),key=randomBytes(32);let time=new Date('2026-10-18T00:00:00Z');const deps={db,encryptionKey:key,objectStore:{put:async(k,b)=>objects.set(k,b),get:async k=>objects.get(k)},now:()=>time};const control=createPersonalDataControl(deps);
 await assert.rejects(control.materialize(principal,{requestId}),e=>e.code==='explicit_export_consent_required');await assert.rejects(createPersonalDataControl({db}).materialize(principal,{requestId,consent:true}),e=>e.status===503);await assert.rejects(control.materialize({...principal,scopes:[]},{requestId,consent:true}),e=>e.status===403);await assert.rejects(control.materialize({...principal,user_id:other},{requestId,consent:true}),e=>e.status===404);
 const otherOrg=randomUUID();await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[otherOrg,actor]);await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'member',$3)",[randomUUID(),otherOrg,actor]);await assert.rejects(control.materialize({...principal,organization_id:otherOrg},{requestId,consent:true}),e=>e.status===404);
 const artifact=await control.materialize(principal,{requestId,consent:true});assert.equal(artifact.status,'export_ready');assert.equal(objects.size,1);assert.equal([...objects.values()][0].includes(Buffer.from('PRIVATE OWN CONTENT')),false);await assert.rejects(control.download({...principal,user_id:other},{id:artifact.id,token:artifact.download_token}),e=>e.status===404);const downloaded=await control.download(principal,{id:artifact.id,token:artifact.download_token});assert.equal(downloaded.bytes.includes(Buffer.from('PRIVATE OWN CONTENT')),true);assert.equal(downloaded.bytes.includes(Buffer.from('OTHER ACTOR SECRET')),false);await assert.rejects(control.download(principal,{id:artifact.id,token:artifact.download_token}),e=>e.status===404);
 const second=await control.materialize(principal,{requestId:await addRequest(),consent:true});time=new Date(time.getTime()+300001);await assert.rejects(control.download(principal,{id:second.id,token:second.download_token}),e=>e.status===404);
 const held=await control.materialize(principal,{requestId:await addRequest('delete'),consent:true});assert.equal(held.execution_authorized,false);assert.equal(held.external_account_purge,false);assert.equal(objects.size,2);
 // Put may succeed remotely and then report failure; the prior reservation still owns its key.
 let reservedUpload,uploadChecks=0;
 const uploadFailure=createPersonalDataControl({...deps,objectStore:{...deps.objectStore,put:async(k,b)=>{
  objects.set(k,b);reservedUpload={object_key:k};
  assert.equal(b.includes(Buffer.from('PRIVATE OWN CONTENT')),false);uploadChecks++;throw Error('private upload failure');
 }}});
 const uploadRequest=await addRequest();await assert.rejects(uploadFailure.materialize(principal,{requestId:uploadRequest,consent:true}),/upload failure/);assert.equal(uploadChecks,1);reservedUpload=(await db.query('SELECT * FROM botsteam.personal_data_artifacts WHERE object_key=$1',[reservedUpload.object_key])).rows[0];assert.equal(reservedUpload.materialization_status,'preparing');
 let finalizeKey;
 const failingDb={transaction:work=>db.transaction(tx=>work({query:async(sql,params)=>{if(sql.includes("SET materialization_status='ready'"))throw Error('private finalization failure');return tx.query(sql,params);}}))};
 const finalizeFailure=createPersonalDataControl({...deps,db:failingDb,objectStore:{...deps.objectStore,put:async(k,b)=>{finalizeKey=k;objects.set(k,b);}}});
 const finalizeRequest=await addRequest();await assert.rejects(finalizeFailure.materialize(principal,{requestId:finalizeRequest,consent:true}),/finalization failure/);
 let timedOut=false;
 const timeoutControl=createPersonalDataControl({...deps,uploadTimeoutMs:5,objectStore:{...deps.objectStore,put:async(k,b,{signal,deadline})=>{assert.ok(deadline instanceof Date);await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{timedOut=true;reject(Error('upload cancelled'));},{once:true}));}}});
 await assert.rejects(timeoutControl.materialize(principal,{requestId:await addRequest(),consent:true}),/upload cancelled/);assert.equal(timedOut,true);
 const preparing=(await db.query("SELECT * FROM botsteam.personal_data_artifacts WHERE materialization_status='preparing'")).rows;assert.equal(preparing.length,3);
 for(const row of preparing){assert.equal(row.consumed_at,null);assert.equal(JSON.stringify(row).includes('PRIVATE OWN CONTENT'),false);}
 for(const request of [uploadRequest,finalizeRequest])assert.equal((await db.query('SELECT body FROM botsteam.platform_records WHERE id=$1',[request])).rows[0].body.status,'export_preparing');
 await assert.rejects(db.query('UPDATE botsteam.personal_data_artifacts SET object_key=$2 WHERE id=$1',[reservedUpload.id,`personal-data/${org}/${randomUUID()}`]),/immutable/);
 time=new Date(time.getTime()+300001);
 const cleanup=createExportRetentionCleanup({db,now:()=>time,objectStore:{delete:async k=>{objects.delete(k);}}});
 const cleanupResult=await cleanup({organizationId:org,actorId:actor,expiredBefore:time.toISOString(),limit:100});assert.equal(cleanupResult.pending,0);
 assert.equal(objects.has(reservedUpload.object_key),false);assert.equal(objects.has(finalizeKey),false);
 const cleaned=(await db.query("SELECT cleanup_status,materialization_status FROM botsteam.personal_data_artifacts WHERE materialization_status='preparing'")).rows;assert.ok(cleaned.every(r=>r.cleanup_status==='deleted'));
 assert.equal((await db.query('SELECT count(*)::int AS n FROM bt_workspace_messages')).rows[0].n,2);

 }finally{await db.close();}
});
