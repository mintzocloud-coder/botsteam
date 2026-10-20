import test from 'node:test';import assert from 'node:assert/strict';
import {createBrowserVoiceClient} from '../lib/live-voice.js';
const org='00000000-0000-4000-8000-000000000001',user='00000000-0000-4000-8000-000000000002',id='00000000-0000-4000-8000-000000000003',thread='00000000-0000-4000-8000-000000000004';
const session={organization_id:org,user_id:user,session_id:'verified-session'},voice={id,thread_id:thread,revision:2,state:'open'};
function fixture({fetchImpl,saved=voice}={}){const requests=[],starts=[];let options,cancels=0;const client=createBrowserVoiceClient({origin:'https://app.example',createTransport:config=>{options=config;return {start:async input=>starts.push(input),cancel:async()=>cancels++,finishInput:async()=>{},interrupt:async()=>{}};},fetchImpl:fetchImpl??(async(url,config)=>{requests.push({url,config});return Response.json({data:url.endsWith('/api/session')?session:saved});})});return {client,requests,starts,config:()=>options,cancels:()=>cancels};}
test('browser live voice rechecks exact persisted session before transport and uses fixed same-origin reads',async()=>{
 const f=fixture();await f.client.start({voice,consent:true});assert.deepEqual(f.starts,[{voiceSessionId:id,revision:2,consent:true}]);assert.equal(f.requests.length,3);assert.equal(f.requests[1].url,'https://app.example/api/domain/voice/'+id);assert.equal(f.requests[1].config.headers['x-organization-id'],org);assert.ok(f.requests.every(r=>r.config.credentials==='same-origin'&&r.config.cache==='no-store'));assert.equal(f.config().current().session_id,session.session_id);await f.client.cancel();assert.equal(f.config().current(),null);
});
test('consent, stale revision, wrong conversation and terminal saved voice cannot open microphone transport',async()=>{
 const f=fixture();await assert.rejects(f.client.start({voice,consent:false}),/consent/);assert.equal(f.requests.length,0);
 for(const saved of [{...voice,revision:3},{...voice,thread_id:id},{...voice,state:'cancelled'},{...voice,state:'linked'}]){const x=fixture({saved});await assert.rejects(x.client.start({voice,consent:true}),/changed/);assert.equal(x.starts.length,0);}
});
test('web bridge rewrites only fixed voice stream paths and preserves raw PCM without forwarding another origin',async()=>{
 const f=fixture();const options=f.config(),path='https://app.example/api/v1/voice/'+id+'/stream/'+thread+'/audio',pcm=new Uint8Array([1,0]);await options.fetchImpl(path,{method:'POST',headers:{'content-type':'audio/pcm','x-organization-id':org},body:pcm,signal:new AbortController().signal});assert.equal(f.requests[0].url,'https://app.example/api/domain/voice/'+id+'/stream/'+thread+'/audio');assert.equal(f.requests[0].config.body,pcm);assert.equal(f.requests[0].config.credentials,'same-origin');for(const url of [path.replace('app.example','evil.example'),path+'?tenant=other',path.replace('/audio','/publish')])await assert.rejects(options.fetchImpl(url,{method:'POST'}),/Unsupported/);
});
test('cancellation while saved session read is pending cannot start microphone afterward',async()=>{
 let release;const wait=new Promise(resolve=>release=resolve);const f=fixture({fetchImpl:async url=>url.endsWith('/api/session')?Response.json({data:session}):wait});const starting=f.client.start({voice,consent:true});await new Promise(resolve=>setTimeout(resolve,0));await f.client.cancel();release(Response.json({data:voice}));await starting;assert.equal(f.starts.length,0);
});
test('expired or unbound browser identity fails before any persisted voice read',async()=>{
 for(const identity of [{...session,session_id:undefined},{...session,organization_id:'invalid'}]){let n=0;const f=fixture({fetchImpl:async()=>{n++;return Response.json({data:identity});}});await assert.rejects(f.client.start({voice,consent:true}),/authenticated/);assert.equal(n,1);assert.equal(f.starts.length,0);}
});
