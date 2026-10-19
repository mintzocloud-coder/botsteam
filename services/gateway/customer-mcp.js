import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {Gateway} from './index.js';
import {createMcpHttpHandler} from './mcp-http.js';
import {createMcpOAuthVerifier} from '../../packages/integration-control/oauth.mjs';
import {loadCurrentAccountSlots} from '../../packages/integration-control/slots.mjs';
import {withTenant} from '../../packages/data/index.mjs';
/** One server-owned tenant/slot resource. All adapters are injected server SDK reads.
 * loadCurrentAuthority must read current membership, product and provider consent
 * using the supplied transaction. No HTTP body fields become authority. */
export function createCustomerMcpService({pool,organizationId,slotId,resource,issuer,keySet,grantStore,tokenActive,loadCurrentAuthority,registry,tools,readMetering,allowedHosts,allowedOrigins=[],clock=Date.now}) {
 const endpoint=new URL(resource);const authority=new URL(issuer);
 if(endpoint.protocol!=='https:'||authority.protocol!=='https:'||endpoint.hash||endpoint.search||!pool?.connect||typeof loadCurrentAuthority!=='function'||!registry||!Array.isArray(tools))throw Error('Trusted customer MCP configuration required');
 if(typeof readMetering?.reserve!=='function'||typeof readMetering?.finish!=='function')throw Error('Durable read metering required');
 const published=tools.map(t=>Object.freeze({...t}));
 for(const t of published){const contract=registry.get(t.toolId,t.version);if(!t.scope||typeof t.adapter!=='function'||!contract?.published||contract.risk!=='read'||contract.schemaVersion!==t.schemaVersion)throw Error('Published read SDK adapter required');}
 const verify=createMcpOAuthVerifier({issuer,resource,keySet,grantStore,tokenActive,now:clock});
 const gateway=new Gateway({registry,clock});
 const metadataPath='/.well-known/oauth-protected-resource'+endpoint.pathname;
 const metadataURL=endpoint.origin+metadataPath;
 const challenge=()=>new Response('Unauthorized',{status:401,headers:{'WWW-Authenticate':`Bearer resource_metadata="${metadataURL}"`,'Cache-Control':'no-store'}});
 const authenticate=async request=>{
  const grant=await verify({request,organization_id:organizationId});if(!grant)return null;
  const client=await pool.connect();try{return await withTenant(client,organizationId,async c=>{
   const slots=await loadCurrentAccountSlots({client:c,organization_id:organizationId,account_ids:grant.account_ids});const slot=slots.find(s=>s.id===slotId);if(!slot)return null;
   const current=await loadCurrentAuthority({client:c,organizationId,userId:grant.user_id,slot,grant});
   if(current?.membershipActive!==true||current.providerAuthorized!==true||!current.productRights?.includes('hosted-mcp'))return null;
   const versions=published.filter(t=>grant.tool_versions.includes(`${t.toolId}@${t.version}`)&&grant.scopes.includes(t.scope)).map(t=>`${t.toolId}@${t.version}`);
   return {principal:{id:grant.user_id,organizationId,authenticated:true},grant:{id:grant.id,organizationId,principalId:grant.user_id,slots:[slot.id],tools:versions,expiresAt:Date.parse(grant.expires_at),epoch:0,scopes:['read']},slot:{id:slot.id,organizationId,assigned:true,verified:true,provider:slot.provider},productRights:current.productRights,channel:'external'};
  });}finally{client.release();}
 };
 return async request=>{
  const url=new URL(request.url);
  if(url.origin!==endpoint.origin)return new Response('Resource denied',{status:404});
  if(url.pathname===metadataPath&&request.method==='GET')return Response.json({resource,authorization_servers:[issuer],bearer_methods_supported:['header'],scopes_supported:[...new Set(published.map(t=>t.scope))]});
  if(url.pathname!==endpoint.pathname||url.search)return new Response('Not found',{status:404});
  let context;try{context=await authenticate(request);}catch{return challenge();}if(!context)return challenge();
  const handler=createMcpHttpHandler({gateway,allowedHosts:allowedHosts??[endpoint.hostname],allowedOrigins,authenticate:async()=>context,tools:published.map(t=>({...t,adapter:async payload=>{
   const fresh=await authenticate(request);if(!fresh)throw Error('Current authority denied');
   gateway.authorize(fresh,{toolId:t.toolId,version:t.version,schemaVersion:t.schemaVersion,slotId});
   const invocationId=randomUUID(),started=performance.now();
   const reserved=await readMetering.reserve({organizationId,userId:fresh.principal.id,slotId,toolId:t.toolId,toolVersion:t.version,invocationId});
   if(reserved?.allowed!==true||reserved.organizationId!==organizationId||reserved.invocationId!==invocationId)throw Error('Read reservation denied');
   let status='failed';
   try{const result=await t.adapter(payload,{organizationId,slotId,provider:fresh.slot.provider,principalId:fresh.principal.id,grantId:fresh.grant.id});status='observed';return result;}
   finally{await readMetering.finish({organizationId,userId:fresh.principal.id,invocationId,status,durationMs:Math.round(performance.now()-started)});}

  }}))});
  return handler(request);
 };
}
