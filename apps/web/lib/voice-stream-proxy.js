import {backendConfig,applicationOrigin} from './backend.js';
const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const route=new RegExp('^voice/'+uuid+'/stream(?:/'+uuid+'/(audio|finish|interrupt|cancel))?$','i');
const error=(message,status)=>Response.json({error:message},{status,headers:{'cache-control':'no-store'}});
/** SSE bypasses the ordinary buffered JSON bridge. Fixed server origin/cookie only. */
export async function voiceStreamProxy(request,path,deps={}){
 const match=route.exec(path);if(!match||request.method!=='POST'||new URL(request.url).search)return error('Unknown voice route.',404);
 let config,origin;try{config=backendConfig(deps.env);origin=applicationOrigin(request,deps.env);}catch{return error('Invalid application configuration.',503);}
 if(!config)return error('Authorized backend is not configured.',503);
 if(request.headers.get('origin')!==origin)return error('Same-origin request required.',403);
 const cookie=(request.headers.get('cookie')||'').split(';').map(value=>value.trim()).find(value=>value.startsWith(config.cookie+'='));if(!cookie)return error('Sign in required.',401);
 const audio=match[1]==='audio',type=audio?'audio/pcm':'application/json';
 if(request.headers.get('content-type')?.split(';')[0]!==type)return error('Unsupported voice content type.',415);
 const headers={'cookie':cookie,'content-type':type},organization=request.headers.get('x-organization-id');
 if(organization){if(!new RegExp('^'+uuid+'$','i').test(organization))return error('Invalid organization.',422);headers['x-organization-id']=organization;}
 const reader=request.body?.getReader();if(!reader)return error('Body required.',400);let size=0,parts=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>(audio?65536:2048)){await reader.cancel();return error('Voice body exceeds limit.',413);}parts.push(value);}}finally{reader.releaseLock();}
 const body=Buffer.concat(parts);if(audio&&(!body.length||body.length%2))return error('PCM16 audio required.',422);
 if(!audio)try{const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')throw Error();}catch{return error('JSON object required.',400);}
 try{
  const response=await(deps.fetch||fetch)(config.origin+'/api/v1/'+path,{method:'POST',headers,body,redirect:'error',cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(match[1]?10000:65000)])});
  if(response.ok&&!match[1]){if(!response.headers.get('content-type')?.startsWith('text/event-stream')){await response.body?.cancel();return error('Invalid voice stream response.',502);}return new Response(response.body,{status:response.status,headers:{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'}});}
  return Response.json(await response.json(),{status:response.status,headers:{'cache-control':'no-store'}});
 }catch{return error('Voice backend unavailable. No completion is confirmed.',502);}
}
