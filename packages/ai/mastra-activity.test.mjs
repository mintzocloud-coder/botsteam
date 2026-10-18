import {test} from 'node:test';import assert from 'node:assert/strict';import {analyzeWithMastra} from './mastra-activity.mjs';
test('official Mastra Agent executes local fixture model without provider network',async()=>{
 let calls=0;
 const model={specificationVersion:'v2',provider:'botsteam-fixture',modelId:'evidence-fixture',supportedUrls:{},
 doGenerate:async()=>{calls++;return {content:[{type:'text',text:'Fixture evidence e1 reviewed.'}],finishReason:'stop',usage:{inputTokens:3,outputTokens:5},warnings:[]};},
 doStream:async()=>{calls++;return {stream:new ReadableStream({start(controller){controller.enqueue({type:'stream-start',warnings:[]});controller.enqueue({type:'text-start',id:'1'});controller.enqueue({type:'text-delta',id:'1',delta:'Fixture evidence e1 reviewed.'});controller.enqueue({type:'text-end',id:'1'});controller.enqueue({type:'finish',finishReason:'stop',usage:{inputTokens:3,outputTokens:5}});controller.close();}})};}};
 const result=await analyzeWithMastra({model,messages:[{role:'user',content:'Analyze supplied evidence e1'}],context:{steps:0,maxSteps:2,remainingBudget:10,modelVersion:'fixture-v1',routeVersion:'fixture-route'}});
 assert.equal(result.status,'analyzed');assert.equal(result.result.text,'Fixture evidence e1 reviewed.');assert.equal(calls,1);assert.equal(result.result.routeVersion,'fixture-route');
});
