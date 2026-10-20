import {randomUUID} from 'node:crypto';
import {createVoiceStreamTransport} from '../../packages/ai/voice-stream.mjs';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const reply=(data,status=200)=>Response.json({data},{status,headers:{'cache-control':'no-store'}});
async function readBytes(request,max){const reader=request.body?.getReader();if(!reader)return Buffer.alloc(0);let size=0,parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();fail(413,'VOICE_STREAM_BODY_LIMIT');}parts.push(Buffer.from(value));}return Buffer.concat(parts);}finally{reader.releaseLock();}}
async function readJson(request){if(request.headers.get('content-type')?.split(';')[0]!=='application/json')fail(415,'VOICE_STREAM_JSON_REQUIRED');try{const body=JSON.parse((await readBytes(request,2048)).toString());if(!body||Array.isArray(body)||typeof body!=='object')fail(422,'VOICE_STREAM_INPUT_REQUIRED');return body;}catch(error){if(error.status)throw error;fail(400,'VOICE_STREAM_INVALID_JSON');}}
const scope=value=>value.organization_id+':'+value.actor_id+':'+value.session_id;
/** Mount once, outside database transactions. Only trusted server composition supplies
 * provider consent, routes and reservation accounting. SSE content never creates an
 * action, task, reviewed transcript or independently verified provider outcome. */
export function createVoiceStreamingHandler({resolvePrincipal,authorizeCurrent,resolveRoute,connectProvider,recordOutcome,allowedOrigins=[],maxConcurrent=2,maxDurationMs=60000}){
 if(typeof resolvePrincipal!=='function'||typeof authorizeCurrent!=='function'||typeof recordOutcome!=='function')throw Error('Authenticated streaming composition required');
 const contexts=new Map(),streams=new Map();
 const principal=async request=>{const p=await resolvePrincipal(request);if(!uuid(p?.organization_id)||!uuid(p?.user_id)||typeof p.session_id!=='string'||!p.session_id||!p.product_rights?.includes('ai-staff'))fail(403,'VOICE_STREAM_AUTHORITY_DENIED');return p;};
 const same=(a,b)=>a.organization_id===b.organization_id&&a.user_id===b.user_id&&a.session_id===b.session_id;
 const current=async record=>{const p=await principal(record.request);if(!same(p,record.principal)||record.abort.signal.aborted)return false;return await authorizeCurrent(record.binding)===true;};
 const transport=createVoiceStreamTransport({maxConcurrent,maxDurationMs,resolveRoute,connectProvider,recordOutcome:outcome=>recordOutcome({...outcome,state:'uncertain',usage:null,usage_proof:'pending'}),authorizeCurrent:async binding=>{const record=contexts.get(scope(binding));if(!record)return false;record.binding=binding;return current(record);}});
 return async request=>{try{
  const url=new URL(request.url),match=/^\/api\/v1\/voice\/([^/]+)\/stream(?:\/([^/]+)\/(audio|finish|interrupt|cancel))?$/.exec(url.pathname);
  if(!match||!uuid(match[1])||match[2]&&!uuid(match[2])||request.method!=='POST'||url.search)fail(404,'VOICE_STREAM_NOT_FOUND');
  if(request.headers.has('origin')&&!allowedOrigins.includes(request.headers.get('origin')))fail(403,'VOICE_STREAM_ORIGIN_DENIED');
  const p=await principal(request);
  if(match[2]){
   const record=streams.get(match[2]);if(!record||record.voiceSessionId!==match[1]||!same(p,record.principal))fail(404,'VOICE_STREAM_NOT_FOUND');
   if(!await current(record))fail(403,'VOICE_STREAM_AUTHORITY_DENIED');
   const action=match[3];
   if(action==='audio'){if(request.headers.get('content-type')?.split(';')[0]!=='audio/pcm')fail(415,'VOICE_STREAM_PCM_REQUIRED');const bytes=await readBytes(request,65536);await record.handle.appendAudio(bytes);}
   else{const body=await readJson(request);if(Object.keys(body).length)fail(422,'VOICE_STREAM_CONTROL_INVALID');if(action==='cancel'){record.finish();return reply({state:'closing',usage:'held'});}if(action==='finish')await record.handle.finishInput();if(action==='interrupt')await record.handle.interrupt();}
   return reply({state:action==='finish'?'input-finished':'accepted',usage:'held'});
  }
  const body=await readJson(request);
  if(Object.keys(body).some(key=>!['revision','microphone_consent'].includes(key))||body.microphone_consent!==true||!Number.isSafeInteger(body.revision)||body.revision<1)fail(422,'VOICE_STREAM_CONSENT_REQUIRED');
  const binding={organization_id:p.organization_id,actor_id:p.user_id,session_id:match[1],revision:body.revision,kind:'voice-realtime'};
  const key=scope(binding);if(contexts.has(key))fail(409,'VOICE_STREAM_ALREADY_OPEN');
  const abort=new AbortController(),signal=AbortSignal.any([request.signal,abort.signal]),id=randomUUID();
  const record={principal:p,request,voiceSessionId:match[1],binding,abort};
  let controller,credit=false,wake,closed=false,readyResolve;
  const ready=new Promise(resolve=>readyResolve=resolve),encoder=new TextEncoder();
  const finish=()=>{if(closed)return;closed=true;abort.abort();wake?.();try{controller?.close();}catch{}Promise.resolve(record.handle?.cancel()).catch(()=>{});};
  record.finish=finish;
  const wait=async options=>{while(!credit&&!closed){await new Promise(resolve=>{let settled=false;const done=()=>{if(settled)return;settled=true;signal.removeEventListener('abort',done);options?.signal?.removeEventListener('abort',done);wake=undefined;resolve();};wake=done;signal.addEventListener('abort',done,{once:true});options?.signal?.addEventListener('abort',done,{once:true});if(signal.aborted||options?.signal?.aborted)done();});if(signal.aborted||options?.signal?.aborted)fail(409,'VOICE_STREAM_CLOSED');}};
  let sending=Promise.resolve();
  const push=async(event,options)=>{await wait(options);if(closed||signal.aborted||options?.signal?.aborted)fail(409,'VOICE_STREAM_CLOSED');if(options?.isCurrent&&!options.isCurrent())return;if(!await current(record))fail(403,'VOICE_STREAM_AUTHORITY_DENIED');credit=false;controller.enqueue(encoder.encode('data: '+JSON.stringify(event)+'\n\n'));};
  const send=(event,options)=>{const result=sending.then(()=>push(event,options));sending=result.catch(()=>{});return result;};
  const stream=new ReadableStream({start(c){controller=c;},pull(){credit=true;wake?.();},cancel(){finish();}},{highWaterMark:0});
  contexts.set(key,record);
  let handle;
  try{handle=await transport.open({principal:p,sessionId:match[1],revision:body.revision,microphoneConsent:true,signal,onEvent:async(event,options)=>{await ready;const safe=event.type==='audio'?{type:'audio',turn:event.turn,audio_base64:event.bytes.toString('base64'),format:event.format}:event;await send(safe,options);}});}
  catch(error){contexts.delete(key);readyResolve();finish();throw error;}
  if(handle.state!=='streaming'){contexts.delete(key);readyResolve();finish();fail(503,'VOICE_STREAM_PROVIDER_UNAVAILABLE');}
  record.handle=handle;streams.set(id,record);
  send({type:'ready',stream_id:id,format:handle.format},{signal}).then(readyResolve,()=>{readyResolve();finish();});
  handle.done.finally(()=>{streams.delete(id);if(contexts.get(key)===record)contexts.delete(key);finish();readyResolve();}).catch(()=>{});
  return new Response(stream,{headers:{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no','x-content-type-options':'nosniff'}});
 }catch(error){return Response.json({error:{code:typeof error.code==='string'&&error.code.startsWith('VOICE_STREAM_')?error.code:'VOICE_STREAM_UNAVAILABLE'}},{status:Number.isInteger(error.status)?error.status:503,headers:{'cache-control':'no-store'}});}};
}
