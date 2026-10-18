import {betterAuth} from 'better-auth';
import {twoFactor} from 'better-auth/plugins';
/** Official Better Auth owns session signatures, passwords, CSRF and origin validation. */
export function createIdentity({database,baseURL,secret,trustedOrigins,emailAndPassword=false,cookiePrefix='botsteam-customer',sendPasswordReset,sendVerificationEmail,requireEmailVerification=false}) {
 const url=new URL(baseURL);if(!database||typeof secret!=='string'||secret.length<32||!Array.isArray(trustedOrigins)||!trustedOrigins.includes(url.origin))throw Error('Identity configuration incomplete');
 if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('Identity origin requires HTTPS');
 return betterAuth({database,baseURL,secret,trustedOrigins,emailAndPassword:{enabled:emailAndPassword,requireEmailVerification,...(sendPasswordReset?{sendResetPassword:sendPasswordReset}:{}),revokeSessionsOnPasswordReset:true},emailVerification:{...(sendVerificationEmail?{sendVerificationEmail}:{}),sendOnSignUp:!!sendVerificationEmail},plugins:[twoFactor({issuer:'BotsTeam',skipVerificationOnEnable:false})],session:{cookieCache:{enabled:false}},advanced:{cookiePrefix,database:{generateId:'uuid'},useSecureCookies:url.protocol==='https:'}});
}
/** membershipLookup must read active membership from authoritative storage for EVERY request. */
export function createSessionResolver({auth,membershipLookup,now=()=>Date.now()}) {
 if(!auth?.api?.getSession||typeof membershipLookup!=='function')throw Error('Resolver dependencies missing');
 return async function resolve(headers,organizationId){
  if(typeof organizationId!=='string'||!organizationId) return null;
  const result=await auth.api.getSession({headers:new Headers(headers),query:{disableCookieCache:true}});
  if(!Number.isFinite(new Date(result?.session?.expiresAt).getTime())||!Number.isFinite(now()))return null;
  if(!result?.user?.id||!result.session?.id||!result.session.expiresAt||new Date(result.session.expiresAt).getTime()<=now())return null;
  const membership=await membershipLookup({organizationId,userId:result.user.id});
  if(!membership||membership.active!==true||membership.organizationId!==organizationId||membership.userId!==result.user.id||!['owner','admin','member','billing','viewer'].includes(membership.role))return null;
  return Object.freeze({userId:result.user.id,organizationId,tenant:organizationId,role:membership.role,email:result.user.email,emailVerified:result.user.emailVerified===true,sessionId:result.session.id});
 };
}

/** Adapter for services/api's existing snake_case principal contract. */
export function createApiSessionResolver(options){
 const resolve=createSessionResolver(options);const roles={owner:'Owner',admin:'Organization Admin',member:'Operator',billing:'Billing Manager',viewer:'Viewer'};
 return async req=>{let organizationId=req.headers['x-organization-id'];if(organizationId===undefined&&typeof options.defaultOrganizationLookup==='function'){const session=await options.auth.api.getSession({headers:new Headers(req.headers),query:{disableCookieCache:true}});if(!session?.user?.id||!Number.isFinite(new Date(session.session?.expiresAt).getTime())||new Date(session.session.expiresAt).getTime()<=Date.now())return null;organizationId=await options.defaultOrganizationLookup({userId:session.user.id});}if(typeof organizationId!=='string')return null;const principal=await resolve(req.headers,organizationId);if(!principal)return null;const rights=typeof options.entitlementLookup==='function'?await options.entitlementLookup({organizationId,userId:principal.userId}):[];if(!Array.isArray(rights))return null;return Object.freeze({user_id:principal.userId,organization_id:principal.organizationId,session_id:principal.sessionId,email:principal.email,email_verified:principal.emailVerified,memberships:[{organization_id:principal.organizationId,role:roles[principal.role],status:'active',capabilities:[],product_rights:rights.filter(r=>['ai-staff','hosted-mcp'].includes(r))}]});};
}
/** Admin surface MUST use a separate Better Auth instance/cookie prefix/database audience. */
export function createAdminSessionResolver({auth,adminLookup,now=()=>Date.now()}){
 if(!auth?.api?.getSession||typeof adminLookup!=='function')throw Error('Admin dependencies missing');
 return async headers=>{const result=await auth.api.getSession({headers:new Headers(headers),query:{disableCookieCache:true}});if(!Number.isFinite(now())||!result?.user?.id||!Number.isFinite(new Date(result.session?.expiresAt).getTime())||new Date(result.session.expiresAt).getTime()<=now())return null;const grant=await adminLookup(result.user.id);if(!grant||grant.active!==true||grant.audience!=='botsteam-super-admin'||!Array.isArray(grant.permissions))return null;return Object.freeze({userId:result.user.id,audience:grant.audience,permissions:Object.freeze([...grant.permissions])});};
}

export function createAdminIdentity(options){if(!options?.baseURL||!options.secret)throw Error('Admin identity configuration required');return createIdentity({...options,cookiePrefix:'botsteam-super-admin'});}

/** Production composition must supply actual delivery adapters; no successful mail delivery is simulated. */
export function createProductionIdentity(options){if(new URL(options.baseURL).protocol!=='https:'||typeof options.sendPasswordReset!=='function'||typeof options.sendVerificationEmail!=='function')throw Error('HTTPS and verified identity email delivery adapters required');return createIdentity({...options,emailAndPassword:true,requireEmailVerification:true});}
