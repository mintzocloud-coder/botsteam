import test from 'node:test';import assert from 'node:assert/strict';
import {createPcm16Encoder,readVoiceEvents,createLiveVoiceClient} from './live-voice-client.mjs';
const id='00000000-0000-4000-8000-000000000001',voice='00000000-0000-4000-8000-000000000002',identity={organization_id:id,user_id:id,session_id:'signed-session'};
test('streaming PCM16 encoder preserves 16k endpoints and resamples across callback boundaries',()=>{
 const encode=createPcm16Encoder(16000),data=encode(new Float32Array([-1,0,1]));assert.deepEqual([...data],[0,128,0,0,255,127]);const down=createPcm16Encoder(48000);assert.equal(down(new Float32Array([1,1])).length,0);assert.deepEqual([...down(new Float32Array([1,-1,-1,-1]))],[255,127,0,128]);assert.throws(()=>createPcm16Encoder(8000));assert.throws(()=>createPcm16Encoder(Infinity));
});
test('SSE parser receives fragmented caption before transport completion and cancels reader',async()=>{
 let controller,cancelled=false;const events=[];const body=new ReadableStream({start(c){controller=c;},cancel(){cancelled=true;}});const parsing=readVoiceEvents(body,event=>events.push(event));const encoder=new TextEncoder();controller.enqueue(encoder.encode('data: {"type":"caption-'));controller.enqueue(encoder.encode('delta","text":"hi"}\n\n'));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(events[0].text,'hi');controller.close();await parsing;assert.equal(cancelled,false);
});
test('SSE parser rejects oversized, malformed and trailing frames',async()=>{
 for(const input of ['data: invalid\n\n','data: {}\n','data: '+ 'x'.repeat(100001)]){const body=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(input));c.close();}});await assert.rejects(readVoiceEvents(body,()=>{}));}
});
test('SSE sink failure cancels provider-facing response source',async()=>{
 let cancelled=false;const body=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {}\n\n'));},cancel(){cancelled=true;}});await assert.rejects(readVoiceEvents(body,()=>{throw Error('revoked');}),/revoked/);assert.equal(cancelled,true);
});
function setup(options={}){
 let mediaResolve,calls=0,stopped=0,closed=0;
 class Context{constructor(){this.sampleRate=48000;}async resume(){}async close(){closed++;}}
 const media=new Promise(resolve=>mediaResolve=resolve);const client=createLiveVoiceClient({origin:'https://api.example',current:()=>identity,verify:async()=>identity,AudioContextCtor:Context,AudioWorkletNodeCtor:class{},getUserMedia:()=>media,fetchImpl:async()=>{calls++;throw Error('unexpected network');},...options});
 return {client,allow:()=>mediaResolve({getTracks:()=>[{stop(){stopped++;}}]}),calls:()=>calls,stopped:()=>stopped,closed:()=>closed};
}
test('microphone consent and fixed HTTPS origin are mandatory before capture',async()=>{
 const f=setup();await assert.rejects(f.client.start({voiceSessionId:voice,revision:1,consent:false}),/consent/);assert.equal(f.calls(),0);assert.throws(()=>createLiveVoiceClient({origin:'http://remote.example'}),/Secure/);await f.client.cancel();
});
test('cancel during microphone permission releases tracks arriving late and never opens stream',async()=>{
 const f=setup();const starting=f.client.start({voiceSessionId:voice,revision:1,consent:true});await new Promise(resolve=>setTimeout(resolve,0));await f.client.cancel();f.allow();await starting;assert.equal(f.stopped(),1);assert.equal(f.calls(),0);assert.ok(f.closed()>=1);
});
test('organization/session change during permission denies provider transmission and releases microphone',async()=>{
 let selected=identity;const f=setup({current:()=>selected,verify:async()=>selected});const starting=f.client.start({voiceSessionId:voice,revision:1,consent:true});await new Promise(resolve=>setTimeout(resolve,0));selected={...identity,session_id:'revoked'};f.allow();await assert.rejects(starting,/workspace changed/);assert.equal(f.stopped(),1);assert.equal(f.calls(),0);
});

test('cancel during initial session verification cannot restart capture after authorization resolves',async()=>{
 let resolveIdentity,captured=0;const verification=new Promise(resolve=>resolveIdentity=resolve);const f=setup({verify:()=>verification,getUserMedia:async()=>{captured++;throw Error('late capture');}});const starting=f.client.start({voiceSessionId:voice,revision:1,consent:true});await new Promise(resolve=>setTimeout(resolve,0));await f.client.cancel();resolveIdentity(identity);await starting;assert.equal(captured,0);assert.equal(f.calls(),0);
});

test('actual client streams PCM input, plays captions/audio, interrupts output and closes capture',async()=>{
 let output,port,stops=0,trackStops=0;const calls=[],captions=[],states=[];
 class Context{
  constructor(){this.sampleRate=48000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}
  async resume(){}async close(){}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
  createBuffer(channels,length,sampleRate){return {duration:length/sampleRate,getChannelData:()=>new Float32Array(length)};}
  createBufferSource(){return {connect(){},disconnect(){},start(){},stop(){stops++;}};}
 }
 class Worklet{constructor(){this.port=port={onmessage:null};}connect(){}disconnect(){}}
 const send=event=>output.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));
 const fetchImpl=async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/stream'))return new Response(new ReadableStream({start(c){output=c;options.signal.addEventListener('abort',()=>{try{c.close();}catch{}},{once:true});send({type:'ready',stream_id:voice,format:'pcm16-16000-mono'});}}),{headers:{'content-type':'text/event-stream'}});
  if(url.endsWith('/interrupt'))send({type:'interrupted',turn:1});
  return Response.json({data:{accepted:true}});
 };
 const client=createLiveVoiceClient({origin:'https://api.example',current:()=>identity,verify:async()=>identity,fetchImpl,AudioContextCtor:Context,AudioWorkletNodeCtor:Worklet,getUserMedia:async()=>({getTracks:()=>[{stop(){trackStops++;}}]}),onCaption:text=>captions.push(text),onState:state=>states.push(state)});
 try{
  await client.start({voiceSessionId:voice,revision:1,consent:true});assert.equal(states.at(-1),'listening');
  port.onmessage({data:new Float32Array(19200).fill(0.25)});await new Promise(resolve=>setTimeout(resolve,0));const audio=calls.find(call=>call.url.endsWith('/audio'));assert.equal(audio.options.body.byteLength,12800);assert.equal(audio.options.headers['content-type'],'audio/pcm');assert.equal(audio.options.credentials,'include');
  send({type:'caption-delta',turn:0,text:'Review invoice',review_required:true});send({type:'audio',turn:0,audio_base64:'AQACAA==',format:'pcm16-16000-mono'});await new Promise(resolve=>setTimeout(resolve,0));assert.deepEqual(captions,['Review invoice']);
  await client.interrupt();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(stops,1);
  send({type:'caption-delta',turn:0,text:'stale'});send({type:'caption-delta',turn:1,text:'New turn'});await new Promise(resolve=>setTimeout(resolve,0));assert.deepEqual(captions,['Review invoice','New turn']);
  await client.finishInput();assert.equal(states.at(-1),'receiving');assert.ok(calls.some(call=>call.url.endsWith('/finish')));
 }finally{await client.cancel();}
 assert.ok(trackStops>=1);assert.equal(port.onmessage,null);assert.ok(calls.some(call=>call.url.endsWith('/cancel')));
});
