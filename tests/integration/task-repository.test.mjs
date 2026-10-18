import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eventSchema} from '../../packages/contracts/index.mjs';
import {PGlite} from '@electric-sql/pglite';
import {PostgresTaskRepository,taskMigration} from '../../services/api/task-repository.mjs';
const command={command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:'same',payload:{objective:'Verify data'}};
const principal={user_id:'11111111-1111-4111-8111-111111111111',organization_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'};
test('durable task and outbox commit together, idempotency survives repository restart',async()=>{
 const db=new PGlite();try{await db.exec(taskMigration);const repo=new PostgresTaskRepository(db);
 const result=await repo.accept(principal,command);assert.equal(result.state,'queued');
 const restored=new PostgresTaskRepository(db);assert.equal((await restored.accept(principal,command)).id,result.id);
 await assert.rejects(restored.accept(principal,{...command,payload:{objective:'changed'}}),{code:'IDEMPOTENCY_CONFLICT'});
 assert.equal((await restored.list(principal)).length,1);
 assert.deepEqual((await restored.resolveCommand(principal,command.command_id)).payload,command.payload);
 assert.equal(await restored.resolveCommand({organization_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},command.command_id),null);
 assert.equal(await restored.get(principal,'invalid-uuid'),null);
 assert.equal(await restored.get({organization_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},result.id),null);
 assert.equal((await db.query('SELECT * FROM bt_task_outbox')).rows.length,1);
 const event=eventSchema.parse((await db.query('SELECT payload FROM bt_task_outbox')).rows[0].payload);assert.equal(event.correlation_id,command.correlation_id);
 }finally{await db.close();}
});
test('concurrent conflicting commands create one logical job and one outbox row',async()=>{
 const db=new PGlite();try{await db.exec(taskMigration);const repo=new PostgresTaskRepository(db);
 const outcomes=await Promise.allSettled([repo.accept(principal,command),repo.accept(principal,command)]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,2);
 assert.equal(new Set(outcomes.map(x=>x.value.id)).size,1);
 assert.equal((await db.query('SELECT * FROM bt_task_outbox')).rows.length,1);
 const event=eventSchema.parse((await db.query('SELECT payload FROM bt_task_outbox')).rows[0].payload);assert.equal(event.correlation_id,command.correlation_id);
 }finally{await db.close();}
});
test('task projections require exact revisions, legal states and evidence before completion',async()=>{
 const db=new PGlite();try{await db.exec(taskMigration);const r=new PostgresTaskRepository(db);const task=await r.accept(principal,command);
 await assert.rejects(r.project(principal,task.id,1,{state:'completed-verified',evidence_refs:[]}),/transition|evidence/);
 await r.project(principal,task.id,1,{state:'running'});
 await assert.rejects(r.project(principal,task.id,1,{state:'verifying'}),/revision/);
 await r.project(principal,task.id,2,{state:'verifying'});
 await assert.rejects(r.project(principal,task.id,3,{state:'completed-verified',evidence_refs:[]}),/evidence/);
 await r.project(principal,task.id,3,{state:'completed-verified',evidence_refs:['fixture-observation/1'],result:{evidence_level:'fixture-passed'}});
 const current=await r.get(principal,task.id);assert.equal(current.state,'completed-verified');assert.deepEqual(current.evidence_refs,['fixture-observation/1']);
 }finally{await db.close();}
});
