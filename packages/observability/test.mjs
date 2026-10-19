import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PGlite} from '@electric-sql/pglite';import {observabilityMigration,appendTelemetryObservation,queryTelemetryAggregates,createPrivilegedTelemetryReader} from './index.mjs';
const A='00000000-0000-0000-0000-000000000001',B='00000000-0000-0000-0000-000000000002';
test('persistent telemetry isolates tenants, rejects private fields, freezes evidence and separates estimated/measured costs',async()=>{
 const db=new PGlite();try{await db.exec(await readFile(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(observabilityMigration);for(const id of [A,B]){await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[id]);await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$1,$1,'owner',$1)",[id]);}
 const cost={kind:'cost',requestId:A,providerId:'fixture',modelId:'fixture-model',status:'ok',costMinor:12,currency:'USD',estimated:false,evidenceRefs:[B]},write=o=>appendTelemetryObservation(db,{organizationId:A,actorId:A,observation:o});
 await write(cost);await write({...cost,estimated:true,costMinor:30});await write({...cost,currency:'INR',costMinor:40});await appendTelemetryObservation(db,{organizationId:B,observation:{...cost,costMinor:999}});
 for(const key of ['prompt','body','credentials','contact','objective','email'])await assert.rejects(write({...cost,[key]:'private'}),/invalid_telemetry_fields/);
 await assert.rejects(write({...cost,costMinor:0.1}),/measurement/);await assert.rejects(write({...cost,evidenceRefs:['email@example.test']}),/evidence/);await assert.rejects(write({...cost,status:'private error body'}),/observation/);
 const clock=()=>new Date(Date.now()+1000),query=args=>queryTelemetryAggregates(db,{organizationId:A,userId:A,clock,...args});const groups=(await query({})).groups;assert.equal(groups.length,3);assert.equal(groups.find(g=>g.currency==='USD'&&!g.estimated).cost_minor,'12');assert.equal(groups.find(g=>g.currency==='USD'&&g.estimated).cost_minor,'30');assert.equal((await query({organizationId:B,userId:B})).groups[0].cost_minor,'999');await assert.rejects(query({organizationId:B}),/telemetry_read_denied/);await assert.rejects(query({limit:101}),/invalid_telemetry_query/);
 await assert.rejects(db.query("UPDATE botsteam.telemetry_observations SET evidence_refs='[]'"),/immutable/);await assert.rejects(db.query('DELETE FROM botsteam.telemetry_observations'),/immutable/);
 let permitted=false,calls=0;const ops=createPrivilegedTelemetryReader({db,clock,authorizeCurrentPermission:async({permission})=>{calls++;assert.equal(permission,'ops.telemetry.read');return permitted;}});await assert.rejects(ops({principal:{},organizationId:B}),/denied/);permitted=true;assert.equal((await ops({principal:{},organizationId:B})).groups[0].cost_minor,'999');permitted=false;await assert.rejects(ops({principal:{},organizationId:B}),/denied/);assert.equal(calls,3);
 await db.exec('CREATE ROLE telemetry_reader; GRANT USAGE ON SCHEMA botsteam TO telemetry_reader; GRANT SELECT ON botsteam.telemetry_observations TO telemetry_reader; SET ROLE telemetry_reader');await db.query("SELECT set_config('app.organization_id',$1,false)",[A]);assert.equal((await db.query('SELECT count(*)::int AS count FROM botsteam.telemetry_observations')).rows[0].count,3);assert.equal((await db.query('SELECT id FROM botsteam.telemetry_observations WHERE organization_id=$1',[B])).rows.length,0);await db.exec('RESET ROLE');
 await db.query('UPDATE botsteam.memberships SET active=false WHERE organization_id=$1',[A]);await assert.rejects(query({}),/denied/);
 }finally{await db.close();}
});

test('instrumentation validates before execution and preserves outcomes through telemetry failures',async()=>{
 const {createTelemetryInstrumentation}=await import('./index.mjs');
 const writes=[],failures=[];let ticks=[10,22.6];
 const instrument=createTelemetryInstrumentation({db:'db',monotonicNow:()=>ticks.shift(),write:async(...args)=>writes.push(args),onTelemetryFailure:code=>failures.push(code)});
 const metadata={organizationId:A,actorId:B,requestId:A,taskId:B,providerId:'fixture',modelId:'fixture-model',evidenceRefs:[B]},result={secret:'private result'};
 assert.equal(await instrument(metadata,async()=>{metadata.evidenceRefs.push(A);return result;}),result);
 assert.deepEqual(writes,[['db',{organizationId:A,actorId:B,observation:{kind:'span',requestId:A,taskId:B,providerId:'fixture',modelId:'fixture-model',status:'ok',estimated:false,evidenceRefs:[B],durationMs:13}}]]);
 let invoked=false;
 for(const extra of [{prompt:'private'},{body:'private'},{status:'ok'},{durationMs:1},{inputTokens:1},{costMinor:1},{[Symbol('private')]:true}])await assert.rejects(instrument({...metadata,...extra},()=>{invoked=true;}),/invalid_telemetry_fields/);
 for(const bad of [{organizationId:'bad'},{actorId:'bad'},{requestId:'bad'},{evidenceRefs:['private']}])await assert.rejects(instrument({...metadata,...bad},()=>{invoked=true;}),/invalid_telemetry/);
 assert.equal(invoked,false);
 const original=Error('private original exception');ticks=[30,35];
 await assert.rejects(instrument(metadata,()=>{throw original;}),e=>e===original);
 assert.equal(writes[1][1].observation.status,'error');assert.equal(JSON.stringify(writes).includes('private'),false);
 const outage=createTelemetryInstrumentation({write:async()=>{throw Error('private database content');},onTelemetryFailure:code=>{failures.push(code);throw Error('private callback content');},monotonicNow:()=>1});
 assert.equal(await outage(metadata,()=>result),result);
 await assert.rejects(outage(metadata,async()=>{throw original;}),e=>e===original);
 const brokenClock=createTelemetryInstrumentation({write:()=>assert.fail('invalid measurement persisted'),monotonicNow:()=>NaN,onTelemetryFailure:code=>failures.push(code)});
 assert.equal(await brokenClock(metadata,()=>result),result);
 assert.deepEqual(failures,['telemetry_write_failed','telemetry_write_failed','telemetry_write_failed']);
});

test('instrumentation persists only measured span metadata for successful and failed operations',async()=>{
 const {createTelemetryInstrumentation}=await import('./index.mjs');const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(observabilityMigration);
  await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[A]);
  let now=100;const instrument=createTelemetryInstrumentation({db,monotonicNow:()=>now+=7});
  const metadata={organizationId:A,actorId:B,requestId:A,evidenceRefs:[B]},secret=Error('private error body');
  await instrument(metadata,()=>({prompt:'private prompt',body:'private body'}));
  await assert.rejects(instrument(metadata,()=>{throw secret;}),e=>e===secret);
  const rows=(await db.query('SELECT actor_id,request_id,status,duration_ms,kind,estimated,input_tokens,output_tokens,cost_minor,currency,evidence_refs FROM botsteam.telemetry_observations ORDER BY status')).rows;
  assert.deepEqual(rows.map(r=>r.status),['error','ok']);
  for(const row of rows){assert.deepEqual(row,{actor_id:B,request_id:A,status:row.status,duration_ms:7,kind:'span',estimated:false,input_tokens:null,output_tokens:null,cost_minor:null,currency:null,evidence_refs:[B]});}
  assert.equal(JSON.stringify(rows).includes('private'),false);
 }finally{await db.close();}
});
