import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {betterAuth} from 'better-auth';
import {jwt,twoFactor} from 'better-auth/plugins';
import {oauthProvider,oauthProviderAuthServerMetadata} from '@better-auth/oauth-provider';
import {jwtVerify} from 'jose';
import {oauthProviderResourceClient} from '@better-auth/oauth-provider/resource-client';
import {withTenant} from '../data/index.mjs';
export const oauthGrantMigration=readFileSync(new URL('./002_oauth_grants.sql',import.meta.url),'utf8');
const denied=()=>{throw Error('OAuth grant denied');};
/** All methods are server-side. authorizeGrant must check current membership, entitlement,
 * published scopes/versions and account ownership using authoritative storage. */
export function createOAuthGrantStore({db,authorizeGrant,now=()=>Date.now()}){
 if(!db||typeof authorizeGrant!=='function')throw Error('OAuth grant dependencies required');
 const tenant=async(org,fn)=>{const c=typeof db.connect==='function'?await db.connect():db;try{return await withTenant(c,org,fn);}finally{if(c!==db)c.release();}};
 return {
  async create(input){
   const {organization_id,user_id,resource,client_id,scopes,account_ids,tool_versions,expires_at}=input;
   if(!organization_id||!user_id||!client_id||!resource||![scopes,account_ids,tool_versions].every(a=>Array.isArray(a)&&a.length&&a.every(x=>typeof x==='string'))||!(Date.parse(expires_at)>now())||Date.parse(expires_at)>now()+30*86400000)denied();
   if(await authorizeGrant(input)!==true)denied();
   const id=randomUUID();await tenant(organization_id,c=>c.query('INSERT INTO botsteam.oauth_grants(id,organization_id,user_id,client_id,resource,scopes,account_ids,tool_versions,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,organization_id,user_id,client_id,resource,JSON.stringify(scopes),JSON.stringify(account_ids),JSON.stringify(tool_versions),expires_at]));return {...input,id};
  },
  async resolve({organization_id,id,user_id,client_id,resource,scopes}){
   if(!organization_id||!id||!user_id||!client_id||!resource||!Array.isArray(scopes)||!scopes.length)return null;
   return tenant(organization_id,async c=>{const g=(await c.query('SELECT * FROM botsteam.oauth_grants WHERE organization_id=$1 AND id=$2 AND revoked_at IS NULL AND expires_at>$3',[organization_id,id,new Date(now()).toISOString()])).rows[0];if(!g||g.user_id!==user_id||g.client_id!==client_id||g.resource!==resource||scopes.some(s=>!g.scopes.includes(s)))return null;for(const id of g.account_ids){const r=(await c.query("SELECT id FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 AND state='connected'",[organization_id,id])).rows[0];if(!r)return null;}return await authorizeGrant(g)===true?g:null;});
  },
  async revoke({organization_id,id}){return tenant(organization_id,async c=>(await c.query('UPDATE botsteam.oauth_grants SET revoked_at=now() WHERE organization_id=$1 AND id=$2 RETURNING id',[organization_id,id])).rows.length===1);}
 };
}
/** Uses the SAME database/baseURL/secret/cookie prefix as customer identity. Replace its
 * Better Auth composition with this one; never create a parallel identity database. */
export function createIntegrationOAuth({database,baseURL,secret,trustedOrigins,resource,scopes,grantStore,authorizeClientManagement=async()=>false,loginPage='/login',consentPage='/oauth/consent',emailAndPassword=false,allowLoopbackDevelopment=false}){
 const origin=new URL(baseURL);const target=new URL(resource);
 const allowedURL=url=>url.protocol==='https:'||(allowLoopbackDevelopment===true&&url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname));
 if(!database||typeof secret!=='string'||secret.length<32||!trustedOrigins?.includes(origin.origin)||!allowedURL(origin)||!allowedURL(target)||!Array.isArray(scopes)||!scopes.length||!scopes.every(s=>typeof s==='string'&&s.length)||!grantStore?.resolve)throw Error('OAuth configuration incomplete');
 const plugin=oauthProvider({loginPage,consentPage,scopes,resources:[{identifier:resource,allowedScopes:scopes,accessTokenTtl:300}],grantTypes:['authorization_code'],accessTokenExpiresIn:300,allowDynamicClientRegistration:false,allowPublicClientPrelogin:true,allowUnauthenticatedClientRegistration:false,clientPrivileges:authorizeClientManagement,resourcePrivileges:authorizeClientManagement,
  customAccessTokenClaims:async({user,scopes:requested,resources,metadata})=>{
   if(resources?.length!==1||resources[0]!==resource)denied();
   const g=await grantStore.resolve({organization_id:metadata?.organization_id,id:metadata?.grant_id,user_id:user?.id,client_id:metadata?.bound_client_id,resource,scopes:requested});if(!g)denied();
   return {organization_id:g.organization_id,grant_id:g.id};
  }});
 const auth=betterAuth({database,baseURL,secret,trustedOrigins,emailAndPassword:{enabled:emailAndPassword},session:{cookieCache:{enabled:false}},advanced:{cookiePrefix:'botsteam-customer',database:{generateId:'uuid'},useSecureCookies:origin.protocol==='https:'},plugins:[jwt(),twoFactor({issuer:'BotsTeam',skipVerificationOnEnable:false}),plugin]});
 // Client management is a server-only provisioning operation. Do not expose these
 // HTTP routes even if an application later adds an admin plugin.
 const handler=request=>{const path=new URL(request.url).pathname;if(path.endsWith('/oauth2/public-client-prelogin')&&request.method==='POST')return auth.handler(request);return /\/(?:admin\/)?oauth2\/(?:.*client|register|.*resource)/.test(path)?Promise.resolve(new Response(null,{status:404})):auth.handler(request);};
 return {auth,handler,authorizationServerMetadata:oauthProviderAuthServerMetadata(auth),protectedResourceMetadata:()=>Response.json({resource,authorization_servers:[baseURL.replace(/\/$/,'')],scopes_supported:scopes,bearer_methods_supported:['header']}),providerPlugin:plugin};
}
/** keySet is a trusted jose JWKS resolver (e.g. createRemoteJWKSet pinned to this AS).
 * organization_id comes from trusted MCP endpoint routing, never an unverified claim. */
export function createMcpOAuthVerifier({issuer,resource,keySet,grantStore,tokenActive,algorithms=['EdDSA'],now=()=>Date.now()}){
 if(!issuer||!resource||!keySet||!grantStore?.resolve||typeof tokenActive!=='function')throw Error('MCP verifier configuration incomplete');
 return async({request,organization_id})=>{try{const m=/^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization')??'');if(!m)return null;const {payload:p,protectedHeader:h}=await jwtVerify(m[1],keySet,{issuer,audience:resource,algorithms,currentDate:new Date(now()),requiredClaims:['exp','iat','sub','client_id','jti','scope']});if(p.cnf||h.typ!=='at+jwt'||p.organization_id!==organization_id||typeof p.scope!=='string')return null;if(await tokenActive({token:m[1],request})!==true)return null;const scopes=p.scope.split(' ').filter(Boolean);const g=await grantStore.resolve({organization_id,id:p.grant_id,user_id:p.sub,client_id:p.client_id,resource,scopes});return g?{id:g.id,organization_id,user_id:g.user_id,scopes,account_ids:g.account_ids,tool_versions:g.tool_versions,expires_at:g.expires_at}:null;}catch{return null;}};
}
/** Called only after application-level owner/admin approval. Fails closed: a partially
 * provisioned client has no grant metadata and therefore cannot receive an access token. */
export async function provisionPublicOAuthClient({auth,grantStore,resource,redirect_uris,client_name,grant,headers}){
 if(!Array.isArray(redirect_uris)||!redirect_uris.length)denied();
 for(const uri of redirect_uris){const u=new URL(uri);if(u.hash||u.username||u.password||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','[::1]'].includes(u.hostname))))denied();}
 const client=await auth.api.adminCreateOAuthClient({headers,body:{client_name,redirect_uris,scope:grant.scopes.join(' '),token_endpoint_auth_method:'none',grant_types:['authorization_code'],response_types:['code'],require_pkce:true,skip_consent:false,resources:[resource]}});
 const persisted=await grantStore.create({...grant,resource,client_id:client.client_id});
 await auth.api.adminUpdateOAuthClient({headers,body:{client_id:client.client_id,update:{metadata:{organization_id:persisted.organization_id,grant_id:persisted.id,bound_client_id:client.client_id}}}});
 return {client_id:client.client_id,grant_id:persisted.id,resource};
}

/** Official resource client performs online introspection, including OAuth revocation
 * and session validity. Configure a confidential RESOURCE SERVER client linked to
 * this resource (not M2M grant authority); never expose its credentials to users. */
export function createOAuthTokenActivityCheck({issuer,resource,jwksUrl,clientId,clientSecret}){
 if(!clientId||!clientSecret)throw Error('Resource introspection credentials required');
 const actions=oauthProviderResourceClient().getActions();
 return async({request})=>{try{await actions.verifyAccessTokenRequest(request,{jwksUrl,verifyOptions:{issuer,audience:resource},remoteVerify:{introspectUrl:issuer.replace(/\/$/,'')+'/oauth2/introspect',clientId,clientSecret,force:true}});return true;}catch{return false;}};
}
