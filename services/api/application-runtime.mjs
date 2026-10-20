import {parseStrict} from '../../packages/policy/index.mjs';
import {createServer} from 'node:http';
import {readEntitlementsInTransaction} from '../../packages/billing/index.mjs';
import {createApi} from './index.mjs';
import {PostgresTaskRepository} from './task-repository.mjs';
import {createDomainRouter,toFetchRequest,sendFetchResponse} from './domain-runtime.mjs';
import {transactionalDatabase} from './transaction.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const roles={owner:'Owner',admin:'Organization Admin',member:'Operator',billing:'Billing Manager',viewer:'Viewer'};
const error=(status,code)=>Response.json({error:{code}},{status,headers:{'cache-control':'no-store'}});
/** Host composition only. Runtime DB must use a nonowner role with RLS enforced;
 * migrations and database lifecycle belong to a separate owner/deployment process. */
export function createApplicationRuntime({db,auth,baseURL,identityDirectory,trustedWebOrigins=[],allowLoopbackDevelopment=false,domainOptions={},adminRuntime,telegramHandler,mcpHandler,mcpPathPrefix='/mcp/'}) {
 const base=new URL(baseURL);const loopback=['localhost','127.0.0.1','[::1]'].includes(base.hostname);
 if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||!(base.protocol==='https:'||(allowLoopbackDevelopment&&loopback&&base.protocol==='http:')))throw Error('HTTPS application origin required');
 if(!auth?.api?.getSession||typeof auth.handler!=='function')throw Error('Official authentication instance required');
 if(typeof identityDirectory?.listOrganizations!=='function'||typeof identityDirectory?.defaultOrganization!=='function')throw Error('BLOCKED_IDENTITY_DIRECTORY: server-owned organization directory required');
 if(typeof readEntitlementsInTransaction!=='function')throw Error('Current transactional billing reader required');
 if(!mcpPathPrefix.startsWith('/')||mcpPathPrefix.startsWith('/api/'))throw Error('Dedicated MCP path prefix required');
 const allowedOrigins=[base.origin,...trustedWebOrigins];for(const value of allowedOrigins){const u=new URL(value);if(u.origin!==value||!(u.protocol==='https:'||(allowLoopbackDevelopment&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.protocol==='http:')))throw Error('Invalid trusted origin');}
 const database=transactionalDatabase(db),repository=new PostgresTaskRepository(db);
 const session=async headers=>{const s=await auth.api.getSession({headers:new Headers(headers),query:{disableCookieCache:true}});return s?.user?.id&&Date.parse(s.session?.expiresAt)>Date.now()?s:null;};
 const resolveSession=async request=>{
  const headers=new Headers(request.headers);const s=await session(headers);if(!s)return null;
  const organizationId=headers.get('x-organization-id')??await identityDirectory.defaultOrganization({userId:s.user.id});if(!uuid.test(organizationId??''))return null;
  return database.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);
   const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[organizationId,s.user.id])).rows[0];if(!roles[member?.role])return null;
   const entitlements=await readEntitlementsInTransaction(tx,organizationId);if(!Array.isArray(entitlements?.productRights))throw Error('Invalid current billing authority');
   return {user_id:s.user.id,organization_id:organizationId,session_id:s.session.id,email:s.user.email,email_verified:s.user.emailVerified===true,memberships:[{organization_id:organizationId,role:roles[member.role],status:'active',capabilities:[],product_rights:entitlements.productRights.filter(r=>['ai-staff','hosted-mcp'].includes(r))}]};
  });
 };
 const domain=createDomainRouter({...domainOptions,db,auth,allowedOrigins,resolveSession});
 const api=createApi({repository,sessionResolver:req=>resolveSession({headers:req.headers})});
 const nodeHandler=async(req,res)=>{
  try{
   const path=new URL(req.url,base.origin).pathname;
   if(req.headers.host&&req.headers.host!==base.host)return sendFetchResponse(error(403,'HOST_DENIED'),res);
   if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin&&!allowedOrigins.includes(req.headers.origin))return sendFetchResponse(error(403,'ORIGIN_DENIED'),res);
   if(adminRuntime&&await adminRuntime.nodeHandler(req,res))return;
   if(mcpHandler&&(path.startsWith(mcpPathPrefix)||path.startsWith('/.well-known/oauth-protected-resource'+mcpPathPrefix)))return sendFetchResponse(await mcpHandler(await toFetchRequest(req,base.origin,65536)),res);
   if(telegramHandler&&path.startsWith('/webhooks/telegram/'))return sendFetchResponse(await telegramHandler(await toFetchRequest(req,base.origin,1048576)),res);
   if(path.startsWith('/api/auth/'))return sendFetchResponse(await auth.handler(await toFetchRequest(req,base.origin,65536)),res);
   if(path==='/api/v1/organizations'){
    const s=await session(req.headers);if(!s)return sendFetchResponse(error(401,'UNAUTHENTICATED'),res);
    if(req.method==='POST'){
     if(!req.headers['content-type']?.startsWith('application/json'))return sendFetchResponse(error(400,'JSON_REQUIRED'),res);
     if(typeof identityDirectory.createOrganization!=='function')return sendFetchResponse(error(503,'ORGANIZATION_CREATION_UNAVAILABLE'),res);
     const request=await toFetchRequest(req,base.origin,8192);let body;
     try{body=parseStrict(await request.text());if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['name','timezone'].includes(k)))throw Error();}catch{return sendFetchResponse(error(400,'INVALID_ORGANIZATION_REQUEST'),res);}
     let created;try{created=await identityDirectory.createOrganization({userId:s.user.id,name:body.name,timezone:body.timezone,idempotencyKey:request.headers.get('idempotency-key')});}catch(e){return sendFetchResponse(error([400,403,409].includes(e.status)?e.status:503,e.code??'ORGANIZATION_CREATION_UNAVAILABLE'),res);}
     if(!uuid.test(created?.id??'')||!await resolveSession({headers:{...req.headers,'x-organization-id':created.id}}))return sendFetchResponse(error(403,'MEMBERSHIP_DENIED'),res);
     return sendFetchResponse(Response.json({data:created},{status:201,headers:{'cache-control':'no-store'}}),res);
    }
    if(req.method!=='GET')return sendFetchResponse(error(405,'METHOD_NOT_ALLOWED'),res);
    const candidates=await identityDirectory.listOrganizations({userId:s.user.id});const organizations=[];
    for(const item of candidates){if(!uuid.test(item.id??''))continue;const p=await resolveSession({headers:{...req.headers,'x-organization-id':item.id}});if(p)organizations.push(item);}
    return sendFetchResponse(Response.json({data:organizations},{headers:{'cache-control':'no-store'}}),res);
   }
   if(path==='/api/v1/session'||path==='/api/v1/tasks'||path.startsWith('/api/v1/tasks/'))return api.emit('request',req,res);
   if(path.startsWith('/api/v1/'))return sendFetchResponse(await domain(await toFetchRequest(req,base.origin,1048576)),res);
   return sendFetchResponse(error(404,'NOT_FOUND'),res);
  }catch(e){if(!res.headersSent)return sendFetchResponse(error(e.status===413?413:503,e.status===413?'PAYLOAD_TOO_LARGE':'APPLICATION_UNAVAILABLE'),res);res.end();}
 };
 const server=createServer(nodeHandler);
 return {server,nodeHandler,repository,resolveSession};
}
