import test from 'node:test';import assert from 'node:assert/strict';import {ScheduleNotFoundError} from '@temporalio/client';import {createRoutineScheduleSync} from './schedules.mjs';
const org='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',base={organizationId:org,routineId:id,revision:1,timezone:'UTC',cron:'0 7 * * *',paused:false,mode:'read-only'};
function mock(){let state,token=0,requests=[],fail=false;const client={schedule:{getHandle:()=>({describe:async()=>{if(!state)throw new ScheduleNotFoundError('missing');return {state:{paused:state.state.paused,note:state.state.notes},raw:{schedule:structuredClone(state),conflictToken:Uint8Array.of(token)}};}}),create:async options=>{state={spec:{cronString:options.spec.cronExpressions,timezoneName:options.spec.timezone},action:{startWorkflow:{input:{payloads:['opaque-encoded']}}},policies:{overlapPolicy:1},state:{paused:options.state.paused,notes:options.state.note}};token++;}},workflowService:{updateSchedule:async request=>{requests.push(request);if(fail){fail=false;throw Error('CAS conflict');}assert.deepEqual(request.conflictToken,Uint8Array.of(token));state=structuredClone(request.schedule);token++;}}};return {client,requests,read:()=>state,conflict:()=>{fail=true;}};}
test('create, revision CAS, exact replay, and stale revisions never reverse pause',async()=>{
 const m=mock(),sync=createRoutineScheduleSync(m.client,{resolveCommandRef:async()=>id});assert.equal((await sync(base)).revision,1);assert.equal(m.requests.length,0);
 await sync({...base,revision:2,paused:true});assert.equal(m.requests.length,1);assert.equal(m.read().state.paused,true);assert.deepEqual(m.read().action,{startWorkflow:{input:{payloads:['opaque-encoded']}}});assert.deepEqual(m.read().policies,{overlapPolicy:1});assert.equal(m.requests[0].namespace,'default');
 await sync({...base,revision:2,paused:true});assert.equal(m.requests.length,1);await assert.rejects(sync(base),/Stale/);assert.equal(m.read().state.paused,true);await assert.rejects(sync({...base,revision:2}),/content mismatch/);
});
test('CAS failure throws; durable retry re-describes and uses a fresh token',async()=>{
 const m=mock(),sync=createRoutineScheduleSync(m.client,{resolveCommandRef:async()=>id});await sync(base);m.conflict();await assert.rejects(sync({...base,revision:2,paused:true}),/CAS conflict/);assert.equal(m.read().state.paused,false);
 await sync({...base,revision:3,paused:true});await assert.rejects(sync({...base,revision:2}),/Stale/);assert.equal(m.read().state.paused,true);
});
test('overlapping stale enable cannot overwrite a newer pause: exact conflict token enforced',async()=>{
 const m=mock(),sync=createRoutineScheduleSync(m.client,{resolveCommandRef:async()=>id});await sync(base);
 const send=m.client.workflowService.updateSchedule;let unblock,entered;const blocked=new Promise(r=>{unblock=r;}),ready=new Promise(r=>{entered=r;});let first=true;
 m.client.workflowService.updateSchedule=async request=>{if(first){first=false;entered();await blocked;}return send(request);};
 const stale=sync({...base,revision:2,paused:false});await ready;await sync({...base,revision:3,paused:true});unblock();await assert.rejects(stale);assert.equal(m.read().state.paused,true);await assert.rejects(sync({...base,revision:2}),/Stale/);
});
