const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const same=(a,b)=>Boolean(a&&b&&a.organization_id===b.organization_id&&a.user_id===b.user_id&&a.session_id===b.session_id);
const fault=(code,status)=>Object.assign(Error(code),{code,status});
export function createPcm16Encoder(sampleRate){
 if(!Number.isFinite(sampleRate)||sampleRate<16000||sampleRate>192000)throw fault('Unsupported microphone sample rate');
 const ratio=sampleRate/16000;let weight=0,sum=0;
 return input=>{const samples=[];for(let i=0;i<input.length;i++){let remaining=1;const value=Number.isFinite(input[i])?Math.max(-1,Math.min(1,input[i])):0;while(remaining>1e-9){const n=Math.min(remaining,ratio-weight);sum+=value*n;weight+=n;remaining-=n;if(weight>=ratio-1e-9){const v=sum/ratio;samples.push(v<0?Math.round(v*32768):Math.round(v*32767));weight=0;sum=0;}}}const bytes=new Uint8Array(samples.length*2),view=new DataView(bytes.buffer);samples.forEach((v,i)=>view.setInt16(i*2,v,true));return bytes;};
}
export async function readVoiceEvents(body,receive,{signal,maxFrame=100000}={}){
 const reader=body.getReader(),decoder=new TextDecoder();let buffer='';
 try{for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});buffer=buffer.replace(/\r\n/g,'\n');if(buffer.length>maxFrame&&!buffer.includes('\n\n'))throw fault('Voice event exceeds limit');let end;while((end=buffer.indexOf('\n\n'))!==-1){const frame=buffer.slice(0,end);buffer=buffer.slice(end+2);if(frame.length>maxFrame)throw fault('Voice event exceeds limit');if(!frame.trim()||frame.startsWith(':'))continue;const lines=frame.split('\n');if(lines.length!==1||!lines[0].startsWith('data: '))throw fault('Invalid voice event frame');await receive(JSON.parse(lines[0].slice(6)));}}if(buffer.trim())throw fault('Incomplete voice event');}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createLiveVoiceClient({origin,current,verify,fetchImpl=globalThis.fetch,getUserMedia=constraints=>navigator.mediaDevices.getUserMedia(constraints),AudioContextCtor=globalThis.AudioContext||globalThis.webkitAudioContext,AudioWorkletNodeCtor=globalThis.AudioWorkletNode,onState=()=>{},onCaption=()=>{},onError=()=>{}}){
 const base=new URL(origin);if(base.origin!==origin||!(base.protocol==='https:'||base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)))throw fault('Secure fixed API origin required');
 let epoch=0,active=null;
 const report=(state)=>onState(state);
 const cleanup=async s=>{if(s.cleaned)return;s.cleaned=true;clearTimeout(s.duration);clearInterval(s.flushTimer);s.capture?.port&&(s.capture.port.onmessage=null);s.capture?.disconnect();s.source?.disconnect();s.silent?.disconnect();s.media?.getTracks().forEach(track=>track.stop());s.playing.forEach(node=>{try{node.stop();}catch{}});s.playing.clear();if(s.moduleUrl)URL.revokeObjectURL(s.moduleUrl);await s.context?.close().catch(()=>{});s.pending=[];s.pendingBytes=0;};
 const check=async s=>{if(active!==s||s.cancelled||s.epoch!==epoch||!same(current(),s.identity))throw fault('Voice workspace changed');const fresh=await verify(s.identity.organization_id);if(active!==s||s.cancelled||!same(fresh,s.identity)||!same(current(),s.identity))throw fault('Voice session changed');return fresh;};
 const call=async(s,action,body,type='application/json')=>{await check(s);const path='/api/v1/voice/'+s.voiceId+'/stream'+(action?'/'+s.streamId+'/'+action:'');const response=await fetchImpl(base.origin+path,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',headers:{'content-type':type,'x-organization-id':s.identity.organization_id},body:type==='application/json'?JSON.stringify(body):body,signal:s.abort.signal});if(!response.ok){let code='Voice service unavailable';try{const b=await response.json();code=b.error?.code||b.error?.message||code;}catch{}throw fault(code,response.status);}if(active!==s||!same(current(),s.identity))throw fault('Voice session changed');return response;};
 const clearPlayback=s=>{s.playing.forEach(node=>{try{node.stop();}catch{}});s.playing.clear();s.playAt=0;};
 const cancel=async()=>{const cancellation=++epoch;const s=active;active=null;if(!s)return;const canCancel=s.streamId&&same(current(),s.identity);s.cancelled=true;s.abort.abort();await cleanup(s);if(epoch===cancellation)report('idle');if(canCancel){try{await fetchImpl(base.origin+'/api/v1/voice/'+s.voiceId+'/stream/'+s.streamId+'/cancel',{method:'POST',credentials:'include',cache:'no-store',redirect:'error',headers:{'content-type':'application/json','x-organization-id':s.identity.organization_id},body:'{}',signal:AbortSignal.timeout(3000)});}catch{}}};
 const fail=async(s,error)=>{if(active!==s)return;await cancel();if(!active){report('stopped');onError(error.message||'Voice stopped');}};
 const flush=async s=>{if(s.sending||!s.streamId||!s.pendingBytes||s.cancelled)return;s.sending=true;const bytes=new Uint8Array(s.pendingBytes);let n=0;for(const part of s.pending){bytes.set(part,n);n+=part.length;}s.pending=[];s.pendingBytes=0;try{await call(s,'audio',bytes,'audio/pcm');}catch(e){await fail(s,e);}finally{s.sending=false;}};
 const receive=async(s,event)=>{
  await check(s);if(event.type==='ready'){if(s.streamId||!uuid(event.stream_id)||event.format!=='pcm16-16000-mono')throw fault('Invalid voice stream identity');s.streamId=event.stream_id;s.readyResolve();return;}
  if(!s.streamId||!Number.isSafeInteger(event.turn)||event.turn<0)throw fault('Invalid voice stream event');
  if(event.type==='interrupted'){if(event.turn<(s.minimumTurn??0))return;s.turn=event.turn;s.interruptPending=false;clearPlayback(s);return;}
  if(s.interruptPending||event.turn!==s.turn)return;
  if(event.type==='caption-delta'){if(typeof event.text!=='string'||(s.captionChars+=event.text.length)>10000)throw fault('Caption limit reached');onCaption(event.text,s.turn);return;}
  if(event.type==='turn-end')return;
  if(event.type!=='audio'||event.format!=='pcm16-16000-mono'||typeof event.audio_base64!=='string'||event.audio_base64.length>90000)throw fault('Invalid voice audio event');
  const binary=atob(event.audio_base64);if(!binary.length||binary.length%2||binary.length>65536||(s.outputBytes+=binary.length)>1920000)throw fault('Voice audio limit reached');
  if(s.playing.size>=32)throw fault('Voice playback backlog reached');
  const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),view=new DataView(bytes.buffer),buffer=s.context.createBuffer(1,bytes.length/2,16000),channel=buffer.getChannelData(0);for(let i=0;i<channel.length;i++)channel[i]=view.getInt16(i*2,true)/32768;
  const node=s.context.createBufferSource();node.buffer=buffer;node.connect(s.context.destination);s.playing.add(node);node.onended=()=>{s.playing.delete(node);node.disconnect();};const start=Math.max(s.context.currentTime,s.playAt);if(start-s.context.currentTime>2)throw fault('Voice playback delay reached');s.playAt=start+buffer.duration;node.start(start);
 };
 return {cancel,
  async start({voiceSessionId,revision,consent}){
   if(consent!==true||!uuid(voiceSessionId)||!Number.isSafeInteger(revision)||revision<1)throw fault('Explicit microphone consent and current voice session required');
   await cancel();if(!AudioContextCtor||!AudioWorkletNodeCtor)throw fault('Live microphone audio is unsupported on this device');
   const attempt=epoch;const identity=await verify();if(attempt!==epoch)return;if(!same(identity,current())||!uuid(identity?.organization_id)||typeof identity.session_id!=='string'||!identity.session_id)throw fault('Current authenticated session required');
   const s={epoch:++epoch,identity,voiceId:voiceSessionId,abort:new AbortController(),playing:new Set(),pending:[],pendingBytes:0,inputBytes:0,outputBytes:0,captionChars:0,playAt:0,turn:0};active=s;s.duration=setTimeout(()=>void cancel(),60000);report('requesting-microphone');
   try{
    s.context=new AudioContextCtor();await s.context.resume();s.media=await getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    if(active!==s||s.epoch!==epoch){await cleanup({...s,cleaned:false});return;}
    await check(s);report('connecting');
    const response=await call(s,'',{revision,microphone_consent:true});if(!response.headers.get('content-type')?.startsWith('text/event-stream')||!response.body)throw fault('Voice stream response required');
    const ready=new Promise(resolve=>s.readyResolve=resolve);s.reading=readVoiceEvents(response.body,event=>receive(s,event),{signal:s.abort.signal});s.reading.catch(e=>fail(s,e));s.reading.then(()=>{if(active===s)fail(s,fault('Voice stream ended. No action was submitted.'));},()=>{});
    await Promise.race([ready,s.reading.then(()=>{throw fault('Voice stream ended before ready');})]);await check(s);
    const code="class Capture extends AudioWorkletProcessor {process(inputs,outputs){const input=inputs[0]?.[0];if(input)this.port.postMessage(input.slice());for(const output of outputs)for(const channel of output)channel.fill(0);return true;}}registerProcessor('botsteam-private-capture',Capture);";
    s.moduleUrl=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));await s.context.audioWorklet.addModule(s.moduleUrl);await check(s);
    const encode=createPcm16Encoder(s.context.sampleRate);s.capture=new AudioWorkletNodeCtor(s.context,'botsteam-private-capture');s.source=s.context.createMediaStreamSource(s.media);s.silent=s.context.createGain();s.silent.gain.value=0;s.source.connect(s.capture);s.capture.connect(s.silent);s.silent.connect(s.context.destination);
    s.capture.port.onmessage=event=>{if(active!==s||s.cancelled||s.inputFinished)return;try{const bytes=encode(event.data);if(!bytes.length)return;if((s.inputBytes+=bytes.length)>1920000||s.pendingBytes+bytes.length>65536)throw fault('Voice audio backlog or duration limit reached');s.pending.push(bytes);s.pendingBytes+=bytes.length;if(s.pendingBytes>=12800)void flush(s);}catch(e){void fail(s,e);}};
    s.flushTimer=setInterval(()=>void flush(s),100);report('listening');
   }catch(e){if(active===s){await cancel();report('stopped');}throw e;}
  },
  async finishInput(){const s=active;if(!s||s.inputFinished)return;s.inputFinished=true;s.capture?.disconnect();s.source?.disconnect();s.media?.getTracks().forEach(track=>track.stop());while(s.sending&&active===s)await new Promise(resolve=>setTimeout(resolve,10));if(active!==s)return;await flush(s);if(active===s){await call(s,'finish',{});report('receiving');}},
  async interrupt(){const s=active;if(!s?.streamId)return;s.interruptPending=true;s.minimumTurn=(s.minimumTurn??s.turn)+1;clearPlayback(s);await call(s,'interrupt',{});},
 };
}
