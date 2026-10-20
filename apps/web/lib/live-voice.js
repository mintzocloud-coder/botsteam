import {createLiveVoiceClient} from '../../native/src/live-voice-client.mjs';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const identical=(a,b)=>a&&b&&a.organization_id===b.organization_id&&a.user_id===b.user_id&&a.session_id===b.session_id;
const fail=message=>{throw Error(message);};
/** Reuses the platform-neutral capture engine; only fixed same-origin web bridges
 * are reachable. Voice drafts and live captions remain separate records.
 */ 
export function createBrowserVoiceClient({origin,fetchImpl=globalThis.fetch,createTransport=createLiveVoiceClient,...events}){
 const base=new URL(origin);if(base.origin!==origin||!(base.protocol==='https:'||base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)))fail('Secure application origin required.');
 let identity=null,generation=0;
 const json=async(path,organization)=>{const response=await fetchImpl(base.origin+path,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:organization?{'x-organization-id':organization}:{}});if(!response.ok){identity=null;fail(response.status===401||response.status===403?'Sign in again to verify your current voice access.':'Voice session is unavailable.');}try{return await response.json();}catch{identity=null;fail('Invalid voice service response.');}};
 const verify=async organization=>{const result=await json('/api/session',organization),value=result.data??result;if(!uuid(value?.organization_id)||!uuid(value?.user_id)||typeof value.session_id!=='string'||!value.session_id||organization&&value.organization_id!==organization){identity=null;fail('A current authenticated organization and session are required.');}identity={organization_id:value.organization_id,user_id:value.user_id,session_id:value.session_id};return identity;};
 const bridge=async(url,options)=>{
  const target=new URL(url);if(target.origin!==base.origin||target.search||target.hash||options.method!=='POST'||!/^\/api\/v1\/voice\/[a-f0-9-]{36}\/stream(?:\/[a-f0-9-]{36}\/(?:audio|finish|interrupt|cancel))?$/i.test(target.pathname))fail('Unsupported live voice request.');
  return fetchImpl(base.origin+target.pathname.replace('/api/v1/','/api/domain/'),{...options,credentials:'same-origin',redirect:'error'});
 };
 const transport=createTransport({...events,origin:base.origin,current:()=>identity,verify,fetchImpl:bridge});
 return {
  async start({voice,consent}){
   if(consent!==true||!uuid(voice?.id)||!Number.isSafeInteger(voice.revision)||voice.revision<1)fail('Select a saved voice session and explicitly consent to microphone streaming.');
   const attempt=++generation,p=await verify();if(attempt!==generation)return;
   const result=await json('/api/domain/voice/'+voice.id,p.organization_id),saved=result.data;
   if(attempt!==generation)return;
   if(!saved||saved.id!==voice.id||saved.revision!==voice.revision||!['open','draft','waiting-provider'].includes(saved.state)||saved.thread_id!==voice.thread_id)fail('Voice session changed. Refresh and review the saved session.');
   const current=await verify(p.organization_id);if(attempt!==generation)return;if(!identical(current,p))fail('Your session changed. Refresh before starting voice.');
   return transport.start({voiceSessionId:saved.id,revision:saved.revision,consent:true});
  },
  finishInput:()=>transport.finishInput(),
  interrupt:()=>transport.interrupt(),
  async cancel(){generation++;await transport.cancel();identity=null;},
 };
}
