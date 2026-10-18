import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TestWorkflowEnvironment} from '@temporalio/testing';
import {Worker} from '@temporalio/worker';
import {fileURLToPath} from 'node:url';
const workflowsPath=fileURLToPath(new URL('./workflows.mjs',import.meta.url));
test('Temporal approval survives worker restart and resumes exact authorized task', {timeout:90000},async()=>{
 const env=await TestWorkflowEnvironment.createLocal();
 const states=[];let dispatched=0;
 const approval={organizationId:'a',digest:'immutable-digest',toolVersion:'v1',expiresAt:Date.now()+60000};
 const activities={
 planBounded:async()=>({approvalRef:'approval/1',intentRef:'intent/1',approval}),
 project:async({state})=>{states.push(state);},
 resolveApprovalDecision:async ref=>{assert.equal(ref.approvalRef,'approval/1');assert.equal(ref.decisionRef,'decision/1');return {...approval,approved:true};},
 recheckAuthority:async()=>({allowed:true}),
 dispatchJournaled:async()=>{dispatched++;return {state:'effect-recorded',receiptRef:'receipt/1'};},
 verifyIndependent:async()=>({verified:true,evidenceRefs:['observation/1']}),
 closeTask:async value=>value,
 };
 const options={connection:env.nativeConnection,taskQueue:'restart-proof',workflowsPath,activities};
 let worker;
 try{
 worker=await Worker.create(options);
 const running=worker.run();
 const handle=await env.client.workflow.start('governedTask',{taskQueue:'restart-proof',workflowId:'approval-restart-test',args:[{commandRef:'command/1',taskRef:'task/1',organizationId:'a'}]});
 const deadline=Date.now()+15000;
 while(!states.includes('waiting-approval')&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
 assert.ok(states.includes('waiting-approval'),'workflow reached durable approval wait');
 worker.shutdown();await running;
 assert.equal(dispatched,0);
 worker=await Worker.create(options);
 await worker.runUntil(async()=>{
 await handle.signal('approvalDecision',{approvalRef:'approval/1',decisionRef:'decision/1'});
 const result=await handle.result();
 assert.equal(result.state,'completed-verified');assert.deepEqual(result.evidenceRefs,['observation/1']);assert.equal(dispatched,1);
 });
 }finally{await env.teardown();}
});
test('real Temporal server rejects duplicate outbox start for the same tenant task', {timeout:90000},async()=>{
 const {startGovernedTask}=await import('./start-task.mjs');const env=await TestWorkflowEnvironment.createLocal();
 try{
 const org='00000000-0000-4000-8000-000000000001',task='00000000-0000-4000-8000-000000000002';
 const event={event_id:crypto.randomUUID(),event_type:'task.queued',schema_version:1,organization_id:org,aggregate_id:task,aggregate_revision:1,occurred_at:new Date().toISOString(),received_at:new Date().toISOString(),actor_ref:'fixture-user',correlation_id:crypto.randomUUID(),causation_id:crypto.randomUUID(),evidence_refs:[],payload:{organizationId:org,taskRef:task,commandRef:crypto.randomUUID()}};
 const first=await startGovernedTask(env.client,event);assert.equal(first.duplicate,false);
 const replay=await startGovernedTask(env.client,{...event,event_id:crypto.randomUUID()});assert.equal(replay.duplicate,true);assert.equal(first.workflowId,replay.workflowId);
 await env.client.workflow.getHandle(first.workflowId).terminate('non-production duplicate-start proof complete');
 // REJECT_DUPLICATE must also protect a closed workflow, not only a running one.
 const closedReplay=await startGovernedTask(env.client,event);assert.equal(closedReplay.duplicate,true);
 }finally{await env.teardown();}
});
