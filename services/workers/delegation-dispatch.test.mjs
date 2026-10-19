import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {WorkflowExecutionAlreadyStartedError} from '@temporalio/client';
import {workforceMigration} from '../../packages/ai/staff-management.mjs';
import {createDelegationDispatch,delegationWorkflowId,startDelegatedSkill} from './delegation-dispatch.mjs';
const org='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000005',other='00000000-0000-4000-8000-000000000006',ref={organizationId:org,delegationId:id};
const receipt=r=>({accepted:true,duplicate:false,...r,workflowId:delegationWorkflowId(r.organizationId,r.delegationId)});
async function fixture(run){const db=new PGlite();try{
 await db.exec('CREATE TABLE bt_tasks(id uuid PRIMARY KEY,organization_id uuid,UNIQUE(organization_id,id));');await db.exec(workforceMigration);
 await db.exec(await readFile(new URL('../../packages/ai/002_workforce_execution.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO bt_tasks VALUES($1,$2)',[id,org]);
 await db.query("INSERT INTO bt_workforce_staff(id,organization_id,actor_id,template_id,template_version,tools,budget,state) VALUES($1,$2,$1,'x','1','[]',1,'active')",[id,org]);
 const insert=async delegation=>db.query("INSERT INTO bt_workforce_delegations(id,organization_id,actor_id,staff_id,task_id,contract) VALUES($1,$2,$3,$3,$3,'{}')",[delegation,org,id]);
 await insert(id);await db.exec(await readFile(new URL('../../packages/ai/003_workforce_dispatch.sql',import.meta.url),'utf8'));
 await run(db,insert);
 }finally{await db.close();}}
test('Temporal gets deterministic IDs and only references; exact official duplicate accepted',async()=>{
 let seen;const client={workflow:{start:async(...args)=>{seen=args;}}};assert.deepEqual(await startDelegatedSkill(client,ref),receipt(ref));assert.equal(seen[0],'delegatedSkill');assert.deepEqual(seen[1].args,[ref]);assert.equal(seen[1].workflowIdReusePolicy,'REJECT_DUPLICATE');
 client.workflow.start=async()=>{throw new WorkflowExecutionAlreadyStartedError('exists',delegationWorkflowId(org,id),'delegatedSkill');};assert.equal((await startDelegatedSkill(client,ref)).duplicate,true);
 client.workflow.start=async()=>{throw new WorkflowExecutionAlreadyStartedError('wrong','other','delegatedSkill');};await assert.rejects(startDelegatedSkill(client,ref));
 client.workflow.start=async()=>{throw {name:'WorkflowExecutionAlreadyStartedError',workflowId:delegationWorkflowId(org,id)};};await assert.rejects(startDelegatedSkill(client,ref));await assert.rejects(startDelegatedSkill(client,{...ref,contract:{}}));
});
test('backfill and trigger persist scheduling; receipt ACK is separate from execution',()=>fixture(async(db)=>{
 assert.equal((await db.query('SELECT count(*) FROM bt_workforce_dispatch_outbox')).rows[0].count,1);
 // Use another task to respect staff/task uniqueness.
 await db.query('INSERT INTO bt_tasks VALUES($1,$2)',[other,org]);await db.query("INSERT INTO bt_workforce_delegations(id,organization_id,actor_id,staff_id,task_id,contract) VALUES($1,$2,$3,$3,$1,'{}')",[other,org,id]);
 let inTransaction=false,calls=0;const wrapped={transaction:async work=>db.transaction(async tx=>{inTransaction=true;try{return await work(tx);}finally{inTransaction=false;}})};
 const relay=createDelegationDispatch({db:wrapped,assertRuntimeAllowed:async()=>true,start:async r=>{assert.equal(inTransaction,false);calls++;return receipt(r);}});
 assert.deepEqual(await relay({organization_id:org}),{accepted:2});assert.equal(calls,2);assert.deepEqual(await relay({organization_id:org}),{accepted:0});assert.equal((await db.query("SELECT count(*) FROM bt_workforce_delegations WHERE state='proposed'")).rows[0].count,2);
}));
test('containment, invalid receipts and Temporal errors leave durable intent pending',()=>fixture(async db=>{
 for(const options of [{assertRuntimeAllowed:async()=>false,start:async()=>{throw Error('must not call');}},{assertRuntimeAllowed:async()=>true,start:async()=>({accepted:true})},{assertRuntimeAllowed:async()=>true,start:async()=>{throw Error('unavailable');}}]){
 await assert.rejects(createDelegationDispatch({db,...options})({organization_id:org}));assert.equal((await db.query('SELECT published_at FROM bt_workforce_dispatch_outbox')).rows[0].published_at,null);
 }
 assert.deepEqual(await createDelegationDispatch({db,assertRuntimeAllowed:async()=>true,start:async()=>{throw Error('cross tenant');}})({organization_id:other}),{accepted:0});
 const policy=(await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='bt_workforce_dispatch_outbox'")).rows[0];assert.equal(policy.relrowsecurity,true);assert.equal(policy.relforcerowsecurity,true);
}));
test('crash after scheduling replays the same ID and ACKs only its duplicate receipt',()=>fixture(async db=>{
 let scheduled=false,failAck=true,starts=0;const client={workflow:{start:async(_name,options)=>{starts++;if(scheduled)throw new WorkflowExecutionAlreadyStartedError('exists',options.workflowId,'delegatedSkill');scheduled=true;}}};
 const wrapped={transaction:work=>db.transaction(tx=>work({query:async(sql,params)=>{if(failAck&&sql.startsWith('UPDATE bt_workforce_dispatch_outbox')){failAck=false;throw Error('crash before ACK');}return tx.query(sql,params);}}))};
 const relay=createDelegationDispatch({db:wrapped,client,assertRuntimeAllowed:async()=>true});await assert.rejects(relay({organization_id:org}),/crash/);assert.equal((await db.query('SELECT published_at FROM bt_workforce_dispatch_outbox')).rows[0].published_at,null);assert.deepEqual(await relay({organization_id:org}),{accepted:1});assert.equal(starts,2);
}));
