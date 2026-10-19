import {BusinessWorkspace} from './index.js';
import {createBusinessHttpHandler} from './http.js';
const STATE_ID='workspace-state';
const response=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
/** Durable Fetch service. repository may be a request-scoped instance or a server-owned
 * factory(principal). It must expose BusinessRepository's authenticated identity checks.
 * Per-request fresh workspaces prevent failed/conflicting requests from leaking mutations.
 */
export function createBusinessService({repository,resolvePrincipal,resolveSource,resolveRecordSource,resolveMember,allowedOrigins=[],maxBytes=65536,maxSnapshotBytes=10485760,clock=()=>new Date()}){
  if(!repository||typeof resolvePrincipal!=='function'||typeof resolveSource!=='function')throw Error('Authenticated repository and resolvers required');
  if(!Number.isSafeInteger(maxSnapshotBytes)||maxSnapshotBytes<1)throw Error('Invalid snapshot limit');
  return async request=>{
    let principal;try{principal=await resolvePrincipal(request);}catch{return response(401,'Unauthorized');}
    if(principal?.authenticated!==true||!principal.tenantId||!principal.actorId)return response(401,'Unauthorized');
    const mutating=request.method==='POST';
    if(!principal.scopes?.includes('business:read')||(mutating&&!principal.scopes.includes('business:write'))||!principal.productRights?.includes('ai-staff'))return response(403,'Permission denied');
    let repo;
    try{repo=typeof repository==='function'?await repository(principal):repository;repo.assertPrincipal(principal,'business:read');if(mutating)repo.assertPrincipal(principal,'business:write');}catch{return response(403,'Repository permission denied');}
    try{
      const state=await repo.read(STATE_ID);
      const workspace=new BusinessWorkspace({tenantId:principal.tenantId,clock,...(state?{snapshot:state.payload.snapshot}:{})});
      const handler=createBusinessHttpHandler({authenticate:async()=>principal,resolveWorkspace:()=>workspace,resolveSource,resolveRecordSource,resolveMember,maxBytes,allowedOrigins});
      const result=await handler(request);
      if(!mutating||result.status>=300)return result;
      const snapshot=workspace.snapshot();
      if(Buffer.byteLength(JSON.stringify(snapshot),'utf8')>maxSnapshotBytes)return response(413,'Workspace snapshot limit exceeded');
      // CAS prevents concurrent workers from overwriting each other's drafts. Failures are
      // retryable only after rereading this durable state; no external side effects exist.
      if(state)await repo.update(STATE_ID,state.revision,{snapshot});
      else await repo.create({id:STATE_ID,tenantId:principal.tenantId,revision:1,kind:'business.workspace',source:{id:'internal:business-workspace',revision:1,authorized:true,tenantId:principal.tenantId},payload:{snapshot}});
      return result;
    }catch(error){
      if(error.code==='23505'||/stale version/i.test(error.message))return response(409,'Workspace changed; reload and retry');
      return response(503,'Business storage unavailable');
    }
  };
}
