import {test} from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
import {PostgresTaskRepository,taskMigration} from '../../services/api/task-repository.mjs';import {relayTasks} from '../../services/api/outbox.mjs';
const p={organization_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',user_id:'11111111-1111-4111-8111-111111111111'};
test('outbox starts only persisted scoped work and ACKs only accepted matching workflow',async()=>{
 const db=new PGlite();try{await db.exec(taskMigration);const repo=new PostgresTaskRepository(db);const command={command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:'relay',payload:{objective:'Analyse source'}};const task=await repo.accept(p,command);
 const seen=[];await assert.rejects(relayTasks(repo,p,async e=>{seen.push(e);throw Error('unavailable');}),/unavailable/);assert.equal((await repo.pendingOutbox(p)).length,1);
 await relayTasks(repo,p,async e=>({accepted:true,organizationId:e.organization_id,taskRef:e.aggregate_id,workflowId:'bt:fixture'}));assert.equal((await repo.pendingOutbox(p)).length,0);
 assert.equal(seen[0].payload.commandRef,command.command_id);assert.equal(seen[0].aggregate_id,task.id);
 assert.equal((await repo.pendingOutbox({...p,organization_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'})).length,0);
 }finally{await db.close();}
});
test('wrong-tenant start receipt never removes queued work',async()=>{
 const db=new PGlite();try{await db.exec(taskMigration);const repo=new PostgresTaskRepository(db);await repo.accept(p,{command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:'relay',payload:{objective:'Test'}});
 await assert.rejects(relayTasks(repo,p,async()=>({accepted:true,organizationId:'other',taskRef:'other'})),/receipt/);assert.equal((await repo.pendingOutbox(p)).length,1);
 }finally{await db.close();}
});
