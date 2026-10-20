const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const text=v=>typeof v==='string'&&v.length>0&&v.length<=500;
/** Server-only resolver must select current published policy and reserve usage before returning.
 * resolveClient returns {id,models,regions,client} with an already configured official SDK client.
 * No credentials, endpoint, model, prompt or language is accepted from the caller.
 * recordOutcome must durably retain uncertain holds, not release on timeout/provider error.
 */
export function createVoiceProviderComposition({resolveRoute,resolveClient,authorizeCurrent,recordOutcome,allowFixtureAudio=false}){
 if(![resolveRoute,resolveClient,authorizeCurrent,recordOutcome].every(f=>typeof f==='function'))throw Error('Trusted voice provider dependencies required');
 return {async transcribe({principal:p,audio_ref,audio,signal}){
  signal?.throwIfAborted();
  if(!text(p?.organization_id)||!text(p?.user_id)||!text(p?.voice_session_id)||!/^voice-audio:[a-f0-9-]{36}$/i.test(audio_ref??''))fail(403,'VOICE_PROVIDER_SCOPE_DENIED');
  const extensions={'audio/webm':'webm','audio/ogg':'ogg','audio/mp4':'mp4'};
  if(!Buffer.isBuffer(audio?.bytes)||audio.bytes.length<1||audio.bytes.length>5242880||!extensions[audio.mime]||!Number.isSafeInteger(audio.duration_ms)||audio.duration_ms<1||audio.duration_ms>60000||!(audio.evidence_level==='scanner-verified'||allowFixtureAudio&&audio.evidence_level==='fixture'))fail(422,'VOICE_PROVIDER_MEDIA_DENIED');
  const context={organization_id:p.organization_id,actor_id:p.user_id,session_id:p.voice_session_id,audio_ref,kind:'voice-transcription'};
  if(await authorizeCurrent(context)!==true)fail(403,'VOICE_PROVIDER_AUTHORITY_DENIED');
  const route=await resolveRoute(context),g=route?.grant;
  if(!route||![route.credential_ref,route.provider_id,route.model,route.region,route.budget_reservation_id].every(text)||g?.organizationId!==p.organization_id||!g.providerIds?.includes(route.provider_id)||!g.models?.includes(route.model)||!g.regions?.includes(route.region)||!g.reservationIds?.includes(route.budget_reservation_id))fail(403,'VOICE_PROVIDER_ROUTE_DENIED');
  const binding={...context,provider_id:route.provider_id,model:route.model,region:route.region,budget_reservation_id:route.budget_reservation_id};
  let dispatched=false,accounted=false;
  try{
   const adapter=await resolveClient({...binding,credential_ref:route.credential_ref});
   if(adapter?.id!==route.provider_id||!adapter.models?.includes(route.model)||!adapter.regions?.includes(route.region)||typeof adapter.client?.audio?.transcriptions?.create!=='function')fail(503,'VOICE_PROVIDER_CLIENT_UNAVAILABLE');
   if(await authorizeCurrent(binding)!==true)fail(403,'VOICE_PROVIDER_AUTHORITY_DENIED');signal?.throwIfAborted();
   // File bytes are from private storage after tenant/session authorization, never a URL.
   const file=new File([audio.bytes],`recording.${extensions[audio.mime]}`,{type:audio.mime});
   dispatched=true;
   const result=await adapter.client.audio.transcriptions.create({model:route.model,file,response_format:'json'},{signal,maxRetries:0});
   // Preserve the hold and actual provider accounting even if the result cannot become a draft.
   const usage=result?.usage?.type==='duration'&&Number.isFinite(result.usage.seconds)&&result.usage.seconds>=0?{type:'duration',seconds:result.usage.seconds}:result?.usage?.type==='tokens'&&['input_tokens','output_tokens','total_tokens'].every(k=>Number.isSafeInteger(result.usage[k])&&result.usage[k]>=0)?{type:'tokens',input_tokens:result.usage.input_tokens,output_tokens:result.usage.output_tokens,total_tokens:result.usage.total_tokens}:null;
   await recordOutcome({...binding,state:'responded',usage});accounted=true;
   signal?.throwIfAborted();if(await authorizeCurrent(binding)!==true)fail(403,'VOICE_PROVIDER_AUTHORITY_DENIED');
   if(typeof result?.text!=='string'||!result.text.trim()||result.text.length>10000)fail(502,'VOICE_PROVIDER_RESULT_INVALID');
   // JSON transcription has no calibrated confidence. Zero explicitly requires review.
   return {transcript:result.text,confidence:0};
  }catch(e){
   if(!accounted)try{await recordOutcome({...binding,state:dispatched?'uncertain':'not-dispatched',usage:null});}catch{fail(503,'VOICE_PROVIDER_ACCOUNTING_UNAVAILABLE');}
   if(e?.status===403&&e?.code==='VOICE_PROVIDER_AUTHORITY_DENIED')throw e;
   fail(signal?.aborted?408:502,signal?.aborted?'VOICE_PROVIDER_CANCELLED':'VOICE_PROVIDER_FAILED');
  }
 }};
}
