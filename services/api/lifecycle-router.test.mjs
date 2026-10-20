import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createDomainRouter} from './domain-runtime.mjs';
import {integrationMigration,connectionLifecycleMigration} from '../../packages/integration-control/index.mjs';
const org='00000000-0000-0000-0000-000000000001',id='00000000-0000-0000-0000-000000000002';
test('real domain lifecycle routes release transactions before SDK/vault and reject stale revisions (fixture)',async()=>{
 const db=new PGlite();await db.exec(integrationMigration+connectionLifecycleMigration);
 await db.exec("CREATE TABLE botsteam.memberships (organization_id uuid,user_id text,active boolean,role text)");await db.query("INSERT INTO botsteam.memberships VALUES($1,'owner',true,'owner')",[org]);
 let held=0,inTx=false,io=0,authority=true,refreshFails=false;
 const pool={query:(...args)=>db.query(...args),connect:async()=>{assert.equal(held,0);held++;return {async query(sql,args){if(sql==='BEGIN'){assert.equal(inTx,false);inTx=true;}const result=await db.query(sql,args);if(sql==='COMMIT'||sql==='ROLLBACK')inTx=false;return result;},release(){assert.equal(inTx,false);held--;}};}};
 const outside=()=>{assert.equal(held,0);assert.equal(inTx,false);io++;};
 const resolveSession=async()=>({user_id:'owner',organization_id:org,memberships:[{organization_id:org,status:'active',role:'Owner',product_rights:['hosted-mcp']}]});
 const options={db:pool,resolveSession,connectionLifecycleOptions:{authorizeCurrent:async()=>{assert.equal(inTx,true);return authority;},resolveReadClient:async()=>{outside();return {test:async()=>{assert.equal(inTx,false);return {read_only:true,evidence_level:'live-read'};}};},refreshCredential:async({binding,...args})=>{outside();assert.equal('client' in args,false);if(refreshFails)throw Error('private provider failure');return {rotated:true,binding};}}};
 const router=createDomainRouter(options);
 const call=async(path,body,handler=router)=>{const res=await handler(new Request('http://fixture/api/v1/'+path,{method:'POST',body:JSON.stringify(body)}));return {status:res.status,...await res.json()};};
 try{
  await db.query("INSERT INTO botsteam.integration_connections(id,organization_id,integration_id,region,seller_id,marketplace_id,state,evidence,created_by) VALUES($1,$2,'amazon','NA','seller','US','connected','{\"evidence_level\":\"live-read\"}','owner')",[id,org]);
  const healthy=await call('connection-tests',{connection_id:id,revision:0});assert.equal(healthy.status,200);assert.equal(healthy.data.health,'healthy');
  const listed=await router(new Request('http://fixture/api/v1/connections'));const rows=await listed.json();assert.equal(listed.status,200);assert.equal(rows.data[0].revision,'1');assert.equal(rows.data[0].health.outcome,'healthy');assert.equal(rows.data[0].health.revision,'1');assert.equal('actor_id' in rows.data[0].health,false);
  const reconnect=`connections/${id}/reconnect`;
  assert.equal((await call(reconnect,{action:'refresh',revision:1})).status,200);assert.equal(io,2);
  assert.equal((await call('connection-tests',{connection_id:id,revision:0})).status,409);assert.equal(io,2);
  authority=false;assert.equal((await call('connection-tests',{connection_id:id,revision:2})).status,409);assert.equal(io,2);authority=true;
  refreshFails=true;const failed=await call(reconnect,{action:'refresh',revision:2});assert.equal(failed.status,200);assert.equal(failed.data.state,'requires-reauthorization');assert.equal(failed.data.evidence_level,'unverified');
  const evidence=(await db.query('SELECT * FROM botsteam.connection_health_evidence')).rows;assert.equal(evidence.length,3);assert.equal(JSON.stringify(evidence).includes('private provider failure'),false);
  const unavailable=createDomainRouter({db:pool,resolveSession});assert.equal((await call('connection-tests',{connection_id:id,revision:3},unavailable)).status,503);
  assert.equal(held,0);assert.equal(inTx,false);
 }finally{await db.close();}
});
