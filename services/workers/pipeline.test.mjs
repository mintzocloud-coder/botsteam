import {test} from 'node:test';import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {memoryAdapter} from 'better-auth/adapters/memory';
import {TestWorkflowEnvironment} from '@temporalio/testing';import {Worker} from '@temporalio/worker';import {fileURLToPath} from 'node:url';
import {createIdentity,createApiSessionResolver} from '../../packages/identity/index.mjs';
import {createApi} from '../api/index.mjs';import {PostgresTaskRepository,taskMigration} from '../api/task-repository.mjs';import {relayTasks} from '../api/outbox.mjs';import {startGovernedTask} from './start-task.mjs';

test('fixture E2E: Better Auth cookie → persisted API command/outbox → real Temporal → verified task GET', {timeout:120000},async()=>{
 const org='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sourceRef='fixture:inventory/sku1/rev1';
 const db=new PGlite();const auth=createIdentity({database:memoryAdapter({user:[],session:[],account:[],verification:[]}),baseURL:'http://localhost:3000',secret:'non-production-pipeline-test-secret-over-32-chars',trustedOrigins:['http://localhost:3000'],emailAndPassword:true});
 let env,server,worker;
 try{
 await db.exec(taskMigration);const repository=new PostgresTaskRepository(db);
 const signup=await auth.api.signUpEmail({body:{email:'pipeline@example.test',password:'Fixture-password-123456',name:'Fixture Operator'},asResponse:true});assert.equal(signup.status,200);
 const cookie=signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');assert.ok(cookie.includes('session_token'));
 const authenticated=await auth.api.getSession({headers:new Headers({cookie}),query:{disableCookieCache:true}});const userId=authenticated.user.id;
 let membershipActive=true;
 const sessionResolver=createApiSessionResolver({auth,membershipLookup:async({organizationId,userId:actor})=>organizationId===org&&actor===userId?{organizationId,userId:actor,role:'owner',active:membershipActive}:null,entitlementLookup:async()=>['ai-staff']});
 server=createApi({sessionResolver,repository});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${server.address().port}`,headers={cookie,'x-organization-id':org,'content-type':'application/json'};
 assert.equal((await fetch(url+'/api/v1/tasks',{headers:{'x-organization-id':org}})).status,401);
 const command={command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:'pipeline-fixture-1',payload:{objective:'Read-only fixture inventory analysis',sourceRefs:[sourceRef],executionMode:'fixture-only'}};
 const posted=await fetch(url+'/api/v1/tasks',{method:'POST',headers,body:JSON.stringify(command)});assert.equal(posted.status,202);const accepted=await posted.json(),taskId=accepted.task_id;
 const principal={organization_id:org,user_id:userId};const queued=(await repository.pendingOutbox(principal))[0];assert.equal(queued.payload.payload.commandRef,command.command_id);
 // New repository object reads persisted exact source references, never request/model memory.
 const restored=new PostgresTaskRepository(db);assert.deepEqual((await restored.resolveCommand(principal,command.command_id)).payload,command.payload);
 env=await TestWorkflowEnvironment.createLocal();let fixtureRuns=0,observations=0;
 const project=async(state,evidence_refs=[],result=null)=>{const current=await restored.get(principal,taskId);return restored.project(principal,taskId,current.revision,{state,evidence_refs,result});};
 const activities={
 planBounded:async({commandRef,organizationId})=>{assert.equal(organizationId,org);const saved=await restored.resolveCommand({organization_id:organizationId},commandRef);assert.ok(saved);assert.equal(saved.actor_id,userId);assert.deepEqual(saved.payload.sourceRefs,[sourceRef]);assert.equal(saved.payload.executionMode,'fixture-only');await project('running');return {intentRef:'fixture:read-only-analysis'};},
 recheckAuthority:async()=>({allowed:membershipActive}),
 dispatchJournaled:async({intentRef})=>{assert.equal(intentRef,'fixture:read-only-analysis');fixtureRuns++;await project('verifying');return {state:'effect-recorded',receiptRef:'fixture:receipt/1'};},
 verifyIndependent:async({receiptRef})=>{assert.equal(receiptRef,'fixture:receipt/1');observations++;return {verified:true,evidenceRefs:[sourceRef,'fixture:observation/1']};},
 closeTask:async({state,evidenceRefs})=>project(state,evidenceRefs,{mode:'fixture-only',summary:'Fixture inventory source reviewed; no external effect'}),
 project:async({state})=>project(state),
 };
 worker=await Worker.create({connection:env.nativeConnection,taskQueue:'pipeline-fixture',workflowsPath:fileURLToPath(new URL('./workflows.mjs',import.meta.url)),activities});
 await worker.runUntil(async()=>{
 const receipt=await relayTasks(restored,principal,event=>startGovernedTask(env.client,event,{taskQueue:'pipeline-fixture'}));assert.deepEqual(receipt,{accepted:1});assert.equal((await restored.pendingOutbox(principal)).length,0);
 const duplicate=await startGovernedTask(env.client,queued.payload,{taskQueue:'pipeline-fixture'});assert.equal(duplicate.duplicate,true);
 const result=await env.client.workflow.getHandle(duplicate.workflowId).result();assert.equal(result.state,'completed-verified');
 });
 const response=await fetch(url+'/api/v1/tasks/'+taskId,{headers});assert.equal(response.status,200);const final=await response.json();assert.equal(final.data.state,'completed-verified');assert.equal(final.data.revision,4);assert.deepEqual(final.data.evidence_refs,[sourceRef,'fixture:observation/1']);assert.equal(final.data.result.mode,'fixture-only');assert.equal(fixtureRuns,1);assert.equal(observations,1);
 membershipActive=false;assert.equal((await fetch(url+'/api/v1/tasks/'+taskId,{headers})).status,401);
 await auth.api.signOut({headers:new Headers({cookie})});assert.equal(await auth.api.getSession({headers:new Headers({cookie}),query:{disableCookieCache:true}}),null);
 }finally{if(server)await new Promise(r=>server.close(r));if(env)await env.teardown();await db.close();}
});
