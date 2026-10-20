import {randomUUID} from 'node:crypto';
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/** Server transport only: provider/route/credentials never cross into returned handle.
 * authorizeCurrent must check current membership, exact persisted voice revision and consent.
 * connectProvider returns {events:AsyncIterable,sendAudio,finishInput,interrupt,close} and
 * must settle after abort. A nonsettling provider retains its capacity slot.
 * onEvent is an awaited, backpressured private authenticated connection sink.
 * recordOutcome retains unknown/uncertain usage holds. No provider is enabled by default.
 */
export function createVoiceStreamTransport({authorizeCurrent,resolveRoute,connectProvider,recordOutcome,maxConcurrent=2,maxDurationMs=60000}){
 if(typeof authorizeCurrent!=='function'||typeof recordOutcome!=='function'||!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16||!Number.isInteger(maxDurationMs)||maxDurationMs<1||maxDurationMs>60000)throw Error('Bounded authorized voice stream dependencies required');
 let active=0;
 return {async open({principal,sessionId,revision,microphoneConsent,onEvent,signal}){
  if(microphoneConsent!==true||!principal?.organization_id||!principal?.user_id||!sessionId||!Number.isSafeInteger(revision)||revision<1||typeof onEvent!=='function')fail(422,'VOICE_STREAM_CONSENT_REQUIRED');
  signal?.throwIfAborted();if(active>=maxConcurrent)fail(429,'VOICE_STREAM_BUSY');active++;
  const binding={organization_id:principal.organization_id,actor_id:principal.user_id,session_id:sessionId,revision,kind:'voice-realtime',stream_id:randomUUID()};
  let adapter,route,closed=false,settled=false,turn=0,inputBytes=0,outputBytes=0,captionChars=0,eventCount=0,inflight=false,reason='completed';
  const abort=new AbortController(),operations=new Set();let timer;
  const authorized=async()=>{if(closed||abort.signal.aborted)fail(409,'VOICE_STREAM_CLOSED');if(await authorizeCurrent(binding)!==true)fail(403,'VOICE_STREAM_AUTHORITY_DENIED');};
  const terminate=why=>{if(closed)return;closed=true;reason=why;abort.abort();};
  const cancel=()=>terminate('cancelled');signal?.addEventListener('abort',cancel,{once:true});
  const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);};
  try{
   await authorized();
   if(typeof resolveRoute!=='function'||typeof connectProvider!=='function'){active--;cleanup();return {state:'waiting-provider'};}
   route=await resolveRoute(binding);await authorized();const g=route?.grant;
   if(!route?.provider_id||!route.model||!route.region||!route.budget_reservation_id||g?.organizationId!==binding.organization_id||!g.providerIds?.includes(route.provider_id)||!g.models?.includes(route.model)||!g.regions?.includes(route.region)||!g.reservationIds?.includes(route.budget_reservation_id))fail(403,'VOICE_STREAM_ROUTE_DENIED');
   Object.assign(binding,{provider_id:route.provider_id,model:route.model,region:route.region,budget_reservation_id:route.budget_reservation_id});
   timer=setTimeout(()=>terminate('duration-limit'),maxDurationMs);timer.unref?.();
   adapter=await connectProvider({...binding,credential_ref:route.credential_ref,signal:abort.signal,format:{encoding:'pcm16',sampleRate:16000,channels:1}});
   if(!adapter?.events?.[Symbol.asyncIterator]||!['sendAudio','finishInput','interrupt','close'].every(k=>typeof adapter[k]==='function'))fail(503,'VOICE_STREAM_PROVIDER_UNAVAILABLE');
   await authorized();
  }catch(e){terminate('open-failed');cleanup();try{await adapter?.close();if(route?.budget_reservation_id)await recordOutcome({...binding,budget_reservation_id:route.budget_reservation_id,state:'uncertain',reason});}finally{active--;}fail(typeof e.code==='string'&&e.code.startsWith('VOICE_STREAM_')?e.status??503:503,typeof e.code==='string'&&e.code.startsWith('VOICE_STREAM_')?e.code:'VOICE_STREAM_OPEN_FAILED');}
  // Cancellation wakes a cooperative event source immediately; ignored abort retains admission.
  abort.signal.addEventListener('abort',()=>{Promise.resolve().then(()=>adapter.close()).catch(()=>{});},{once:true});
  const done=(async()=>{
   try{
    for await(const event of adapter.events){
     if(closed)break;await authorized();
     if(++eventCount>512)fail(429,'VOICE_STREAM_EVENT_LIMIT');
     if(event?.turn!==turn)continue; // Explicit interruption invalidates late captions/audio.
     if(event.type==='caption-delta'){
      if(typeof event.text!=='string'||(captionChars+=event.text.length)>10000)fail(422,'VOICE_STREAM_CAPTION_LIMIT');
      await onEvent({type:'caption-delta',turn,text:event.text,review_required:true},{signal:abort.signal,isCurrent:()=>event.turn===turn});
     }else if(event.type==='audio'){
      if(!Buffer.isBuffer(event.bytes)||!event.bytes.length||event.bytes.length%2||event.bytes.length>65536||(outputBytes+=event.bytes.length)>1920000)fail(422,'VOICE_STREAM_AUDIO_LIMIT');
      await onEvent({type:'audio',turn,bytes:Buffer.from(event.bytes),format:'pcm16-16000-mono'},{signal:abort.signal,isCurrent:()=>event.turn===turn});
     }else if(event.type==='turn-end')await onEvent({type:'turn-end',turn,review_required:true},{signal:abort.signal,isCurrent:()=>event.turn===turn});
     else fail(502,'VOICE_STREAM_EVENT_INVALID');
    }
    if(!closed)reason='provider-ended';
   }catch{reason=abort.signal.aborted?reason:'failed';}
   finally{
    terminate(reason);
    try{await adapter.close();await Promise.allSettled([...operations]);await recordOutcome({...binding,state:reason==='provider-ended'?'responded':'uncertain',reason,input_bytes:inputBytes,output_bytes:outputBytes});settled=true;}
    finally{cleanup();active--;}
   }
   return {state:settled?'closed':'accounting-pending',reason};
  })();
  // Prevent an unattended disconnected client from producing an unhandled rejection.
  done.catch(()=>{});
  const operate=fn=>{if(inflight)return Promise.reject(Object.assign(Error('VOICE_STREAM_BACKPRESSURE'),{status:429}));inflight=true;const running=(async()=>{try{await authorized();await fn();await authorized();}catch(e){terminate('operation-failed');if(typeof e.code==='string'&&e.code.startsWith('VOICE_STREAM_'))throw e;fail(502,'VOICE_STREAM_OPERATION_FAILED');}finally{inflight=false;}})();operations.add(running);running.then(()=>operations.delete(running),()=>operations.delete(running));return running;};
  return {state:'streaming',format:'pcm16-16000-mono',done,
   appendAudio:bytes=>operate(async()=>{if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length%2||bytes.length>65536||inputBytes+bytes.length>Math.min(1920000,Math.floor(maxDurationMs*32)))fail(422,'VOICE_STREAM_AUDIO_LIMIT');inputBytes+=bytes.length;await adapter.sendAudio(Buffer.from(bytes),{turn,signal:abort.signal});}),
   finishInput:()=>operate(()=>adapter.finishInput({turn,signal:abort.signal})),
   interrupt:()=>operate(async()=>{turn++;await adapter.interrupt({turn,signal:abort.signal});await onEvent({type:'interrupted',turn},{signal:abort.signal});}),
   cancel:()=>{terminate('cancelled');return done;}
  };
 }};
}
