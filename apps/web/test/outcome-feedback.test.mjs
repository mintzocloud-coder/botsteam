import test from 'node:test';import assert from 'node:assert/strict';import {feedbackPayload,createOutcomeFeedbackClient} from '../lib/outcome-feedback.js';
const org='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',key='00000000-0000-4000-8000-000000000003';
const task={id,organizationId:org,state:'completed-verified',revision:4},form={requestId:key,rating:4,useful:true,correction:'Review the latest source.',confirmed:true};
const current={id,organization_id:org,state:'completed-verified',revision:4,objective:'Analyze inventory',created_at:'2026-10-20T10:00:00Z',evidence_refs:['source:fixture']};
const saved={id:key,taskId:id,taskRevision:4,rating:4,useful:true,correction:form.correction,classification:'user-reported-on-verified-task',businessOutcomeVerified:false,policyChanged:false};
test('feedback helper requires explicit confirmation and never emits policy grants',()=>{assert.deepEqual(feedbackPayload(task,form),{requestId:key,taskId:id,expectedRevision:4,rating:4,useful:true,correction:form.correction});assert.throws(()=>feedbackPayload(task,{...form,confirmed:false}));assert.throws(()=>feedbackPayload({...task,state:'unknown-effect'},form));});
test('submission refreshes exact task/session and persists only the confirmed versioned assessment',async()=>{
 const calls=[],client=createOutcomeFeedbackClient(async(path,options)=>{calls.push({path,options});return Response.json(path==='/api/session'?{data:{organization_id:org}}:path.startsWith('/api/work/')?{data:current}:{data:saved});});
 assert.deepEqual(await client.submit(task,form),saved);assert.deepEqual(calls.map(x=>x.path),['/api/session','/api/work/'+id,'/api/session','/api/domain/outcome-feedback']);assert.deepEqual(JSON.parse(calls.at(-1).options.body),feedbackPayload(task,form));assert.equal(calls.at(-1).options.headers['x-organization-id'],org);
});
test('changed task, organization and false verified outcome response are rejected',async()=>{
 let writes=0;const changed=createOutcomeFeedbackClient(async path=>{if(path==='/api/session')return Response.json({data:{organization_id:org}});if(path.startsWith('/api/work/'))return Response.json({data:{...current,revision:5}});writes++;return Response.json({data:saved});});await assert.rejects(changed.submit(task,form),/changed/);assert.equal(writes,0);
 const falseClaim=createOutcomeFeedbackClient(async path=>Response.json(path==='/api/session'?{data:{organization_id:org}}:path.startsWith('/api/work/')?{data:current}:{data:{...saved,businessOutcomeVerified:true}}));await assert.rejects(falseClaim.submit(task,form),/invalid/);
});
