import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceStreamingHandler} from './voice-streaming.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',voice='00000000-0000-4000-8000-000000000003';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(options={}){
 let live=true;const queue=[],waiters=[],audio=[],outcomes=[],controls=[];let ended=false;
 const events={push(value){if(waiters.length)waiters.shift()({value,done:false});else queue.push(value);},close(){ended=true;while(waiters.length)waiters.shift()({done:true});},[Symbol.asyncIterator](){return this;},next(){if(queue.length)return Promise.resolve({value:queue.shift(),done:false});if(ended)return Promise.resolve({done:true});return new Promise(resolve=>waiters.push(resolve));}};
 const route={provider_id:'fixture',credential_ref:'vault:fixture',model:'voice',region:'fixture',budget_reservation_id:'reserved',grant:{organizationId:org,providerIds:['fixture'],models:['voice'],regions:['fixture'],reservationIds:['reserved']}};
 const handler=createVoiceStreamingHandler({resolvePrincipal:async request=>live?{organization_id:org,user_id:request.headers.get('x-other-actor')||actor,session_id:'authenticated-session',product_rights:['ai-staff']}:null,authorizeCurrent:async()=>live,resolveRoute:async()=>route,connectProvider:async()=>({events,sendAudio:async bytes=>audio.push(bytes),finishInput:async()=>controls.push('finish'),interrupt:async value=>controls.push(value.turn),close:async()=>events.close()}),recordOutcome:async outcome=>outcomes.push(outcome),allowedOrigins:['https://app.example'],...options});
 const request=(path='',body={},headers={})=>new Request('https://api.example/api/v1/voice/'+voice+'/stream'+path,{method:'POST',headers:{origin:'https://app.example','content-type':'application/json',...headers},body:body instanceof Uint8Array?body:JSON.stringify(body)});
 const open=()=>handler(request('',{revision:1,microphone_consent:true}));
 const frame=async reader=>{const result=await reader.read();return result.done?null:JSON.parse(new TextDecoder().decode(result.value).slice(6).trim());};
 return {handler,request,open,frame,events,audio,outcomes,controls,revoke(){live=false;}};
}
test('SSE delivers captions/audio before input finishes and exposes no server provider credentials',async()=>{
 const f=fixture(),response=await f.open();assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'text/event-stream');const reader=response.body.getReader(),ready=await f.frame(reader);assert.equal(ready.type,'ready');assert.match(ready.stream_id,/^[a-f0-9-]{36}$/);assert.equal('credential_ref' in ready,false);
 const base='/'+ready.stream_id;assert.equal((await f.handler(f.request(base+'/audio',new Uint8Array([1,0,2,0]),{'content-type':'audio/pcm'}))).status,200);assert.equal(f.audio[0].length,4);
 f.events.push({type:'caption-delta',turn:0,text:'Review this draft'});assert.equal((await f.frame(reader)).text,'Review this draft');
 f.events.push({type:'audio',turn:0,bytes:Buffer.from([1,0])});assert.equal((await f.frame(reader)).audio_base64,'AQA=');
 const interrupted=f.handler(f.request(base+'/interrupt'));assert.equal((await f.frame(reader)).type,'interrupted');assert.equal((await interrupted).status,200);
 f.events.push({type:'caption-delta',turn:0,text:'stale'});f.events.push({type:'caption-delta',turn:1,text:'New turn'});assert.equal((await f.frame(reader)).text,'New turn');
 assert.equal((await f.handler(f.request(base+'/cancel'))).status,200);assert.equal(await f.frame(reader),null);await tick();assert.equal(f.outcomes[0].state,'uncertain');assert.equal(f.outcomes[0].usage,null);
});
test('provider is unavailable without configured adapters and explicit consent is mandatory',async()=>{
 const f=fixture({resolveRoute:undefined,connectProvider:undefined});assert.equal((await f.open()).status,503);assert.equal((await f.handler(f.request('',{revision:1}))).status,422);assert.equal((await f.handler(f.request('',{revision:1,microphone_consent:true},{origin:'https://evil.example'}))).status,403);
});
test('foreign actor controls and revoked session cannot receive further private captions',async()=>{
 const f=fixture(),response=await f.open(),reader=response.body.getReader(),ready=await f.frame(reader);
 assert.equal((await f.handler(f.request('/'+ready.stream_id+'/cancel',{}, {'x-other-actor':'00000000-0000-4000-8000-000000000099'}))).status,404);
 f.revoke();f.events.push({type:'caption-delta',turn:0,text:'private'});assert.equal(await f.frame(reader),null);
});
test('oversized raw audio is rejected before provider transmission and disconnect releases a settled stream',async()=>{
 const f=fixture(),response=await f.open(),reader=response.body.getReader(),ready=await f.frame(reader);
 assert.equal((await f.handler(f.request('/'+ready.stream_id+'/audio',new Uint8Array(65538),{'content-type':'audio/pcm'}))).status,413);assert.equal(f.audio.length,0);
 f.events.push({type:'caption-delta',turn:0,text:'backpressured'});await tick();await reader.cancel();await tick();assert.equal(f.outcomes.length,1);
});
test('duration limit wakes an unread stream instead of retaining a blocked output sink',async()=>{
 const f=fixture({maxDurationMs:10}),response=await f.open();await new Promise(resolve=>setTimeout(resolve,30));const reader=response.body.getReader();assert.equal((await reader.read()).done,true);assert.equal(f.outcomes.length,1);
});
