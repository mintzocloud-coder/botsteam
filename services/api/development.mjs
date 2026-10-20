import {createSourceFieldMappingResolver} from '../../packages/admin/source-field-mapping.mjs';
import {createListingSchemaResolver} from '../../packages/admin/listing-schema.mjs';
import {createAdminTelemetryLookup} from '../../packages/admin/telemetry.mjs';
import {createServer} from 'node:http';import {randomUUID} from 'node:crypto';
import {toNodeHandler} from 'better-auth/node';
import {createFixturePostgresIdentity} from '../../packages/identity/fixture-postgres.mjs';
import {createApiSessionResolver} from '../../packages/identity/index.mjs';
import {parseStrict} from '../../packages/policy/index.mjs';
import {createApi} from './index.mjs';
import {createBillingHandler} from '../../packages/billing/lifecycle.mjs';
import {createVerifiedSlotBinder} from '../../packages/integration-control/slots.mjs';
import {readEntitlementsInTransaction} from '../../packages/billing/index.mjs';
import {createPublishedCommerceOptions} from './commerce-runtime.mjs';
import {createFixtureOAuthIdentity} from '../../packages/integration-control/fixture-oauth.mjs';
import {createOAuthGrantStore} from '../../packages/integration-control/oauth.mjs';
import {createAdminReadModels} from '../../packages/admin/read-models.mjs';
import {createWorkforceResolvers} from '../../packages/admin/workforce-resolvers.mjs';
import {createCustomerMcpService} from '../gateway/customer-mcp.js';
import {createPublishedRegistryResolver} from '../../packages/admin/published-registry.mjs';
import {createTelegramFetchIngestion} from '../../packages/commerce/src/telegram-fetch.js';
import {createDevelopmentAdminRuntime} from './admin-runtime.mjs';
import {migrateDomains,createDomainRouter,toFetchRequest,sendFetchResponse} from './domain-runtime.mjs';import {PostgresTaskRepository,taskMigration} from './task-repository.mjs';
/** Runnable cloud-development composition. DB owner role and fixture entitlements
 * are expressly NOT a production auth, billing, DB-role or deployment proof. */
export async function createDevelopmentRuntime({dataDir,baseURL,secret,fixtureAiStaff=false,trustedWebOrigins=[],adminOptions,resolveIntegrationAdapter,bindVerifiedSlot,connectionLifecycleOptions,telegramOptions,oauthOptions,workforceOptions={},billingOptions={},commerceOptions={},mcpOptions,dataControlOptions={},voiceOptions={},voiceStreamingOptions}){
 const origin=new URL(baseURL).origin;const trustedOrigins=[origin,...trustedWebOrigins];for(const value of trustedOrigins){const u=new URL(value);if(u.origin!==value||!['http:','https:'].includes(u.protocol))throw Error('Invalid trusted web origin');}
 if(!['localhost','127.0.0.1','[::1]'].includes(new URL(baseURL).hostname))throw Error('Development runtime is loopback only');
 const identity=await createFixturePostgresIdentity({dataDir,baseURL,secret,trustedOrigins,emailAndPassword:true});const db=identity.client;
 await db.exec('CREATE TABLE IF NOT EXISTS bt_dev_schema(version integer PRIMARY KEY);');
 if(!(await db.query('SELECT version FROM bt_dev_schema WHERE version=1')).rows.length)await db.transaction(async tx=>{await tx.exec(taskMigration);await tx.exec(`CREATE TABLE bt_dev_memberships(organization_id uuid NOT NULL,user_id uuid NOT NULL,name text NOT NULL,timezone text NOT NULL,role text NOT NULL,active boolean NOT NULL DEFAULT true,PRIMARY KEY(organization_id,user_id));INSERT INTO bt_dev_schema VALUES(1);`);});
 await migrateDomains(db);
 await db.transaction(async tx=>{await tx.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) SELECT DISTINCT ON(organization_id) organization_id,organization_id,user_id FROM bt_dev_memberships ON CONFLICT DO NOTHING');await tx.query('INSERT INTO botsteam.memberships(id,organization_id,user_id,role,active,created_by) SELECT gen_random_uuid(),organization_id,user_id,role,active,user_id FROM bt_dev_memberships ON CONFLICT(organization_id,user_id) DO NOTHING');});
 const oauth=oauthOptions?await createFixtureOAuthIdentity({...oauthOptions,client:db,baseURL:origin+'/api/auth',secret,trustedOrigins,emailAndPassword:true,allowLoopbackDevelopment:true,grantStore:oauthOptions.grantStore??createOAuthGrantStore({db,authorizeGrant:oauthOptions.authorizeGrant??(async()=>false)})}):null;
 if(oauth)identity.auth=oauth.auth;
 const repository=new PostgresTaskRepository(db);
 const resolve=createApiSessionResolver({auth:identity.auth,
 membershipLookup:async({organizationId,userId})=>{const row=(await db.query('SELECT * FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[organizationId,userId])).rows[0];return row?{organizationId:row.organization_id,userId:row.user_id,role:row.role,active:row.active}:null;},
 defaultOrganizationLookup:async({userId})=>(await db.query('SELECT organization_id FROM botsteam.memberships WHERE user_id=$1 AND active=true ORDER BY organization_id LIMIT 1',[userId])).rows[0]?.organization_id,
 entitlementLookup:async({organizationId})=>fixtureAiStaff?['ai-staff']:db.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);return (await readEntitlementsInTransaction(tx,organizationId)).productRights;})});
 const admin=adminOptions?await createDevelopmentAdminRuntime({...createAdminReadModels({customerDb:db}),telemetryLookup:createAdminTelemetryLookup({customerDb:db}),...adminOptions,customerDb:db,baseURL,customerSecret:secret,customerDataDir:dataDir,trustedWebOrigins}):null;
 const registry=admin?createPublishedRegistryResolver({db:admin.db,resolveAdapter:resolveIntegrationAdapter}):null;
 const workforce=admin?createWorkforceResolvers({adminDb:admin.db}):{};
 const mcp=mcpOptions?createCustomerMcpService(mcpOptions):null;
 const telegram=telegramOptions?createTelegramFetchIngestion({...telegramOptions,db}):null;
 const billingWebhook=createBillingHandler({...billingOptions,db,resolvePrincipal:async()=>null});
 const domain=createDomainRouter({connectionLifecycleOptions,voiceOptions,voiceStreamingOptions,dataControlOptions,workforceOptions:{...workforce,...workforceOptions},billingOptions,bindVerifiedSlot:bindVerifiedSlot??createVerifiedSlotBinder({loadEntitlements:readEntitlementsInTransaction}),resolveInviteIdentity:async request=>{const organization_id=request.headers.get('x-organization-id');if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(organization_id??''))return null;const session=await identity.auth.api.getSession({headers:request.headers,query:{disableCookieCache:true}});return session?.user?.id?{user_id:session.user.id,email:session.user.email,email_verified:session.user.emailVerified===true,organization_id:organization_id.toLowerCase(),memberships:[],product_rights:[],capabilities:[]}:null;},commerceOptions:{...(admin?{resolveListingSchema:createListingSchemaResolver({adminDb:admin.db}),resolveSourceFieldMapping:createSourceFieldMappingResolver({adminDb:admin.db})}:{}),...(registry&&resolveIntegrationAdapter?createPublishedCommerceOptions({registry,resolveAdapter:resolveIntegrationAdapter}):{}),...commerceOptions},integrationRegistry:registry?registry.integrationRegistry:[],db,auth:identity.auth,allowedOrigins:trustedOrigins,resolveSession:request=>resolve({headers:Object.fromEntries(request.headers)})});
 const api=createApi({sessionResolver:resolve,repository});const authHandler=toNodeHandler(identity.auth);
 const server=createServer(async(req,res)=>{
 try{const path=new URL(req.url,origin).pathname;
 if(admin&&await admin.nodeHandler(req,res))return;
 if(mcp&&(path===new URL(mcpOptions.resource).pathname||path==='/.well-known/oauth-protected-resource'+new URL(mcpOptions.resource).pathname))return sendFetchResponse(await mcp(await toFetchRequest(req,new URL(mcpOptions.resource).origin)),res);
 if(path==='/api/v1/billing/webhooks/invoices')return sendFetchResponse(await billingWebhook(await toFetchRequest(req,origin)),res);
 if(telegram&&path.startsWith('/webhooks/telegram/'))return sendFetchResponse(await telegram.fetch(await toFetchRequest(req,origin)),res);
 if(oauth&&path==='/.well-known/oauth-authorization-server/api/auth')return sendFetchResponse(await oauth.authorizationServerMetadata(await toFetchRequest(req,origin)),res);
 if(oauth&&path.startsWith('/api/auth/'))return sendFetchResponse(await oauth.handler(await toFetchRequest(req,origin)),res);
 if(path.startsWith('/api/auth/'))return authHandler(req,res);
 if(path==='/api/v1/organizations'){
 res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
 const session=await identity.auth.api.getSession({headers:new Headers(req.headers),query:{disableCookieCache:true}});
 if(!session?.user?.id){res.writeHead(401).end(JSON.stringify({error:{code:'UNAUTHENTICATED',message:'Sign in required'}}));return;}
 if(req.method==='GET'){const rows=(await db.query("SELECT m.organization_id AS id,COALESCE(d.name,'Business') AS name,COALESCE(d.timezone,'Asia/Kolkata') AS timezone FROM botsteam.memberships m LEFT JOIN bt_dev_memberships d ON d.organization_id=m.organization_id AND d.user_id=m.user_id WHERE m.user_id=$1 AND m.active=true ORDER BY name,m.organization_id",[session.user.id])).rows;res.writeHead(200).end(JSON.stringify({data:rows}));return;}
 if(req.method!=='POST'){res.writeHead(405).end('{}');return;}
 if(req.headers.origin&&!trustedOrigins.includes(req.headers.origin)){res.writeHead(403).end('{}');return;}
 let size=0,chunks=[];for await(const c of req){size+=c.length;if(size>8192){res.writeHead(413).end('{}');return;}chunks.push(c);}
 let body;try{body=parseStrict(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));if(typeof body.name!=='string'||!body.name.trim()||body.name.length>120||typeof body.timezone!=='string')throw Error();new Intl.DateTimeFormat('en',{timeZone:body.timezone}).format();}catch{res.writeHead(400).end(JSON.stringify({error:{code:'INVALID_REQUEST',message:'Valid business name and timezone required'}}));return;}
 const id=randomUUID();await db.transaction(async tx=>{await tx.query("INSERT INTO bt_dev_memberships(organization_id,user_id,name,timezone,role) VALUES($1,$2,$3,$4,'owner')",[id,session.user.id,body.name.trim(),body.timezone]);await tx.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[id,session.user.id]);await tx.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'owner',$3)",[randomUUID(),id,session.user.id]);});res.writeHead(201).end(JSON.stringify({data:{id,name:body.name.trim(),timezone:body.timezone},mode:'non-production',fixture_entitlements:fixtureAiStaff}));return;
 }
 if(path.startsWith('/api/v1/')&&path!=='/api/v1/session'&&!path.startsWith('/api/v1/tasks'))return sendFetchResponse(await domain(await toFetchRequest(req,origin)),res);
 api.emit('request',req,res);
 }catch{if(!res.headersSent)res.writeHead(500,{'content-type':'application/json'});res.end('{"error":{"code":"INTERNAL_ERROR","message":"Request could not be completed"}}');}
 });
 return {server,auth:identity.auth,repository,db,admin,registry,telegram,oauth,mcp,close:async()=>{await admin?.close();await identity.close();}};
}
