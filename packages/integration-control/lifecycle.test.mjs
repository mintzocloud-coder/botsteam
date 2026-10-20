import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {integrationMigration} from './index.mjs';
import {connectionLifecycleMigration,createConnectionLifecycle} from './lifecycle.mjs';
const org='00000000-0000-0000-0000-000000000001',id='00000000-0000-0000-0000-000000000002';
test('PGlite lifecycle persists immutable scoped evidence, CAS and failed-refresh reauthorization (fixture)',async()=>{
 const db=new PGlite();await db.exec(integrationMigration+connectionLifecycleMigration);
 try {
 await db.query("INSERT INTO botsteam.integration_connections(id,organization_id,integration_id,region,seller_id,marketplace_id,state,evidence,created_by) VALUES($1,$2,'amazon','NA','seller','US','connected','{\"evidence_level\":\"live-read\"}','owner')",[id,org]);
 let authority=true,mode='ok',calls=0,inTx=false,checkedOut=false;
 const client={query:async(sql,args)=>{if(sql==='BEGIN')inTx=true;const result=await db.query(sql,args);if(sql==='COMMIT'||sql==='ROLLBACK')inTx=false;return result;},release(){assert.equal(inTx,false);checkedOut=false;}};const pool={connect:async()=>{assert.equal(checkedOut,false);checkedOut=true;return client;}};
 const lifecycle=createConnectionLifecycle({db:pool,authorizeCurrent:async()=>{assert.equal(inTx,true);return authority;},resolveReadClient:async()=>{assert.equal(inTx,false);assert.equal(checkedOut,false);return {test:async()=>{assert.equal(inTx,false);assert.equal(checkedOut,false);calls++;if(mode==='race')await db.query("UPDATE botsteam.integration_connections SET state='revoked' WHERE id=$1",[id]);return {read_only:true,evidence_level:'live-read',secret:'MUST_NOT_PERSIST'};}};},refreshCredential:async({binding,...args})=>{assert.equal('client' in args,false);assert.equal(inTx,false);assert.equal(checkedOut,false);calls++;if(mode==='fail')throw Error('SECRET');return {rotated:true,binding:mode==='remap'?{...binding,sellerId:'other'}:binding};}});
 const row=async()=>(await db.query('SELECT * FROM botsteam.integration_connections WHERE id=$1',[id])).rows[0];
 const run=async(operation,revision)=>lifecycle({principal:{organization_id:org,user_id:'owner'},connectionId:id,operation,expectedRevision:revision});
 const healthy=await run('test',0);assert.equal(healthy.health,'healthy');assert.equal(healthy.revision,'1');
 await assert.rejects(run('refresh',0),/connection_revision_conflict/);assert.equal(calls,1);
 authority=false;await assert.rejects(run('refresh',1),/current_authority_denied/);assert.equal(calls,1);authority=true;
 mode='remap';const failed=await run('refresh',1);assert.equal(failed.state,'requires-reauthorization');assert.equal((await row()).seller_id,'seller');
 const evidence=(await db.query('SELECT * FROM botsteam.connection_health_evidence')).rows;assert.equal(evidence.length,2);assert.equal(JSON.stringify(evidence).includes('SECRET'),false);assert.equal(JSON.stringify(evidence).includes('MUST_NOT'),false);
 await assert.rejects(db.query("UPDATE botsteam.connection_health_evidence SET outcome='healthy'"),/immutable/);
 await assert.rejects(run('test',2),/connection_not_active/);
 await db.query("UPDATE botsteam.integration_connections SET state='connected' WHERE id=$1",[id]);mode='race';await assert.rejects(run('test',3),/connection_revision_conflict/);assert.equal((await row()).state,'revoked');assert.equal((await db.query('SELECT * FROM botsteam.connection_health_evidence')).rows.length,2);
 }finally{await db.close();}
});
