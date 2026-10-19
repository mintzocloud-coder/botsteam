import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {dataControlMigration,createPersonalDataControl,exportMaterializationMigration} from './data-control.mjs';
import {exportRetentionMigration,createExportRetentionCleanup} from './export-retention.mjs';

test('expired export cleanup commits revocation before deleting, retries storage failures and isolates bounded tenant work',async()=>{
 const db=new PGlite();try{
 for(const migration of ['../data/migrations/001_trust.sql','./migration.sql','./002_account.sql'])await db.exec(readFileSync(new URL(migration,import.meta.url),'utf8'));
 await db.exec(dataControlMigration);await db.exec(exportRetentionMigration);await db.exec(exportMaterializationMigration);
 const org=randomUUID(),other=randomUUID(),actor=randomUUID(),expired='2026-10-18T00:00:00Z',now=new Date('2026-10-19T00:00:00Z');
 for(const id of [org,other])await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[id,actor]);
 await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'member',$3)",[randomUUID(),org,actor]);
 const objects=new Set(),add=async(organizationId,expiresAt)=>{
  const request=randomUUID(),id=randomUUID(),key=`personal-data/${organizationId}/${id}`;
  await db.query("INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,'data_request',$3,$4)",[request,organizationId,JSON.stringify({source:'ORIGINAL PERSONAL RECORD',request_kind:'export'}),actor]);
  await db.query('INSERT INTO botsteam.personal_data_artifacts(id,organization_id,actor_id,request_id,object_key,sha256,byte_length,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,1,$6,$7)',[id,organizationId,actor,request,key,'unused',expiresAt]);objects.add(key);return {id,request,key};
 };
 const first=await add(org,expired),second=await add(org,expired),foreign=await add(other,expired),fresh=await add(org,'2026-10-20T00:00:00Z');
 let fail=true,calls=0;
 const control=createPersonalDataControl({db,now:()=>now,encryptionKey:randomBytes(32),objectStore:{put:async()=>{},get:()=>assert.fail('revoked download reached storage')}});
 const cleanup=createExportRetentionCleanup({db,now:()=>now,objectStore:{delete:async key=>{
  calls++;const row=(await db.query('SELECT * FROM botsteam.personal_data_artifacts WHERE object_key=$1',[key])).rows[0];assert.equal(row.cleanup_status,'pending');assert.ok(row.consumed_at);assert.ok(row.revoked_at);
  await assert.rejects(control.download({organization_id:org,user_id:actor,scopes:['account:data:download']},{id:row.id,token:'old-token'}),e=>e.status===404);
  if(fail)throw Error('PRIVATE STORAGE FAILURE');objects.delete(key);
 }}});
 const args={organizationId:org,actorId:actor,expiredBefore:expired,limit:1};
 for(const bad of [{limit:0},{limit:101},{expiredBefore:'2026-10-21T00:00:00Z'},{organizationId:'bad'},{actorId:'bad'}])await assert.rejects(cleanup({...args,...bad}),/bounds/);
 assert.equal(calls,0);assert.deepEqual(await cleanup(args),{selected:1,deleted:0,pending:1});
 const pending=(await db.query("SELECT * FROM botsteam.personal_data_artifacts WHERE cleanup_status='pending'")).rows[0];
 await assert.rejects(db.query("UPDATE botsteam.personal_data_artifacts SET cleanup_status='active',consumed_at=NULL,revoked_at=NULL,expires_at='2099-01-01' WHERE id=$1",[pending.id]),/permanent/);
 fail=false;assert.deepEqual(await cleanup({...args,limit:100}),{selected:2,deleted:2,pending:0});
 assert.equal(objects.has(first.key),false);assert.equal(objects.has(second.key),false);assert.ok(objects.has(foreign.key));assert.ok(objects.has(fresh.key));
 assert.equal((await db.query('SELECT count(*)::int AS n FROM botsteam.platform_records')).rows[0].n,4);
 const rows=(await db.query('SELECT cleanup_status,cleanup_attempts FROM botsteam.personal_data_artifacts WHERE organization_id=$1 AND expires_at<=$2',[org,expired])).rows;
 assert.ok(rows.every(r=>r.cleanup_status==='deleted'));assert.equal(rows.reduce((n,r)=>n+r.cleanup_attempts,0),3);
 const audit=(await db.query('SELECT action FROM botsteam.platform_audit WHERE organization_id=$1',[org])).rows.map(r=>r.action);
 assert.equal(audit.filter(a=>a==='personal_data.export_expired').length,2);assert.equal(audit.filter(a=>a==='personal_data.export_cleanup_retry').length,1);assert.equal(audit.filter(a=>a==='personal_data.export_artifact_deleted').length,2);
 assert.deepEqual(await cleanup({...args,limit:100}),{selected:0,deleted:0,pending:0});
 // A crash/failure after object deletion leaves the committed pending row retryable.
 const orphan=await add(org,expired);let failFinalize=true;
 const failingDb={transaction:work=>db.transaction(tx=>work({query:async(sql,params)=>{if(failFinalize&&sql.includes("SET cleanup_status='deleted'"))throw Error('database unavailable');return tx.query(sql,params);}}))};
 const retry=createExportRetentionCleanup({db:failingDb,now:()=>now,objectStore:{delete:async key=>{objects.delete(key);}}});
 assert.deepEqual(await retry(args),{selected:1,deleted:0,pending:1});assert.equal(objects.has(orphan.key),false);
 assert.equal((await db.query('SELECT cleanup_status FROM botsteam.personal_data_artifacts WHERE id=$1',[orphan.id])).rows[0].cleanup_status,'pending');
 failFinalize=false;assert.deepEqual(await retry(args),{selected:1,deleted:1,pending:0});
 // Never pass a malformed or cross-tenant storage key to the private adapter.
 const corrupt=await add(org,expired);await assert.rejects(db.query('UPDATE botsteam.personal_data_artifacts SET object_key=$2 WHERE id=$1',[corrupt.id,foreign.key]),/immutable/);assert.ok(objects.has(foreign.key));

 }finally{await db.close();}
});
