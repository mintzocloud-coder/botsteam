import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkCenterReader,workTask,taskStateDescription} from '../lib/work-center.js';
const org='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const record={id,organization_id:org,objective:'Inspect inventory',state:'waiting-provider',revision:3,created_at:'2026-10-20T10:00:00Z',evidence_refs:['source:inventory'],result:{reason:'Provider unavailable',kind:'analysis',external_effect:false,credential:'not displayed'}};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
test('typed task projection preserves backend states, exact revision and recorded evidence only',()=>{
 const task=workTask(record,org);assert.equal(task.state,'waiting-provider');assert.equal(task.revision,3);assert.deepEqual(task.evidenceRefs,['source:inventory']);assert.deepEqual(task.result,{kind:'analysis',reason:'Provider unavailable',externalEffect:false});assert.equal(JSON.stringify(task).includes('credential'),false);assert.match(taskStateDescription['unknown-effect'],/Reconciliation/);
 for(const patch of [{state:'success'},{revision:0},{organization_id:other},{evidence_refs:['x','x']},{created_at:'invalid'}])assert.throws(()=>workTask({...record,...patch},org));
});
test('reader resolves session afresh, uses only same-origin GET reads, validates list and detail scope',async()=>{
 const calls=[];const read=createWorkCenterReader(async(url,options)=>{calls.push({url,options});return response(url==='/api/session'?{data:{organization_id:org}}:{data:url==='/api/work'?[record]:record,observed_at:'2026-10-20T11:00:00Z'});});
 assert.equal((await read()).tasks[0].id,id);assert.equal((await read(id)).task.revision,3);assert.equal(calls.filter(call=>call.url==='/api/session').length,2);assert.equal(calls[1].options.headers['x-organization-id'],org);assert.ok(calls.every(call=>call.options.cache==='no-store'&&call.options.method===undefined));
 await assert.rejects(read('invalid'),/Invalid task/);
 const wrong=createWorkCenterReader(async url=>response(url==='/api/session'?{data:{organization_id:org}}:{data:{...record,id:other}}));await assert.rejects(wrong(id),/does not match/);
});
test('authentication failure performs no task request; malformed or cross-tenant payloads fail closed',async()=>{
 let calls=0;const denied=createWorkCenterReader(async()=>{calls++;return response({error:{message:'Session expired'}},401);});await assert.rejects(denied(),/Session expired/);assert.equal(calls,1);
 for(const data of [[{...record,organization_id:other}],[record,record],{items:[record]}]){const read=createWorkCenterReader(async url=>response(url==='/api/session'?{data:{organization_id:org}}:{data}));await assert.rejects(read());}
});
test('cancellation requires reviewed queued revision and sends no retry or authority fields',async()=>{
 const {cancelQueuedTask}=await import('../lib/work-center.js');const task=workTask({...record,state:'queued'},org),calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url,options});return response(url==='/api/session'?{data:{organization_id:org}}:{data:{id,state:'cancelled',revision:4}});};
 await assert.rejects(cancelQueuedTask(task,false,fetchImpl),/Review/);assert.equal(calls.length,0);await cancelQueuedTask(task,true,fetchImpl);assert.deepEqual(JSON.parse(calls[1].options.body),{expectedRevision:3});assert.equal(calls[1].options.method,'POST');assert.equal(calls[1].url,'/api/work/'+id+'/cancel');
 await assert.rejects(cancelQueuedTask({...task,state:'unknown-effect'},true,fetchImpl),/queued/);
 await assert.rejects(cancelQueuedTask(task,true,async()=>response({data:{organization_id:other}})),/Organization changed/);
});
test('task history accepts recorded ordered revisions and rejects stale current revision',async()=>{
 const {readTaskHistory}=await import('../lib/work-center.js');const task=workTask(record,org),data={taskRef:id,currentRevision:3,events:[{revision:1,state:'queued',recorded_at:'2026-10-20T10:00:00Z',evidence_refs:[]},{revision:3,state:'waiting-provider',recorded_at:'2026-10-20T11:00:00Z',evidence_refs:['source:inventory']}]};
 const history=await readTaskHistory(task,async()=>response({data}));assert.deepEqual(history.map(event=>event.revision),[1,3]);
 await assert.rejects(readTaskHistory(task,async()=>response({data:{...data,currentRevision:4}})),/Task changed/);
 await assert.rejects(readTaskHistory(task,async()=>response({data:{...data,events:[...data.events].reverse()}})),/unsupported/);
});
