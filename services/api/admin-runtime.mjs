import {createHash} from 'node:crypto';
import {qualityEvaluationsMigration,createQualityEvaluationHandler} from '../../packages/ai/quality-evaluations.mjs';
import {createAdminBillingChangeRequestLookup} from '../../packages/admin/billing-change-requests.mjs';
/** Isolated non-production admin identity and domain composition. No bootstrap HTTP route. */
import {mfaSessionMigration,createMfaSessionHandler} from '../../packages/admin/mfa-session.mjs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import * as schema from '../../packages/identity/schema.mjs';
import {adminMigration,createAdminIdentity,bootstrapAdminIdentity,createAdminPrincipalResolver,createAdminHandler,createEvidenceRegistry,createRuntimeControls,assertRuntimeAllowed} from '../../packages/admin/index.mjs';

export async function createDevelopmentAdminRuntime({dataDir,baseURL,secret,customerSecret,customerDataDir,trustedWebOrigins=[],env=process.env,authenticateVerifier=async()=>null,diagnosticsLookup,customerLookup,operationsLookup,telemetryLookup,subscriptionLookup,customerDb,qualityEvaluationOptions={},requireMfa=true}){
 const origin=new URL(baseURL).origin;
 if(!['localhost','127.0.0.1','[::1]'].includes(new URL(baseURL).hostname))throw Error('Development admin runtime is loopback only');
 if(customerSecret&&secret===customerSecret)throw Error('Admin secret must be independent');
 if(dataDir&&customerDataDir&&resolve(dataDir)===resolve(customerDataDir))throw Error('Admin database must be independent');
 const trustedOrigins=[origin,...trustedWebOrigins];
 for(const value of trustedOrigins){const u=new URL(value);if(u.origin!==value||!['http:','https:'].includes(u.protocol))throw Error('Invalid trusted admin origin');}
 const db=new PGlite(dataDir);
 try{
 await db.exec(await readFile(new URL('../../packages/identity/identity.sql',import.meta.url),'utf8'));
 await db.exec(adminMigration);await db.exec(mfaSessionMigration);await db.exec('CREATE TABLE IF NOT EXISTS botsteam_admin.module_migrations(name text PRIMARY KEY,digest text NOT NULL)');
 await db.transaction(async tx=>{const digest=createHash('sha256').update(qualityEvaluationsMigration).digest('hex');const previous=(await tx.query('SELECT digest FROM botsteam_admin.module_migrations WHERE name=$1',['quality-evaluations-001'])).rows[0];if(previous){if(previous.digest!==digest)throw Error('Applied admin evaluation migration changed');return;}await tx.exec(qualityEvaluationsMigration);await tx.query('INSERT INTO botsteam_admin.module_migrations(name,digest) VALUES($1,$2)',['quality-evaluations-001',digest]);});
 const identityOptions={database:drizzleAdapter(drizzle(db,{schema}),{provider:'pg',schema}),baseURL,secret,trustedOrigins};
 const auth=createAdminIdentity(identityOptions);
 const secureAuthHandler=createMfaSessionHandler({auth,db});
 await bootstrapAdminIdentity({identityOptions,db,env});
 const evidence=createEvidenceRegistry({db,authenticateVerifier});
 const resolveAdminPrincipal=createAdminPrincipalResolver({auth,db,requireMfa});
 const qualityRead=createQualityEvaluationHandler({...qualityEvaluationOptions,db,resolveAdminPrincipal});
 const billingChangeRequestLookup=customerDb?createAdminBillingChangeRequestLookup({adminDb:db,customerDb}):null;
 const domain=createAdminHandler({db,resolveAdminPrincipal,verifyEvidence:input=>evidence.verify(input),runtimeControl:createRuntimeControls(),diagnosticsLookup,customerLookup,operationsLookup,telemetryLookup,subscriptionLookup,billingChangeRequestLookup});
 const matched=path=>path==='/api/admin-auth'||path.startsWith('/api/admin-auth/')||path==='/api/v1/admin'||path.startsWith('/api/v1/admin/');
 const handle=async request=>{
  const path=new URL(request.url).pathname;if(!matched(path))return null;
  // Domain writes also require an explicit trusted browser origin; auth enforces its own CSRF policy.
  if(!['GET','HEAD','OPTIONS'].includes(request.method)&&!trustedOrigins.includes(request.headers.get('origin')))return Response.json({error:'Trusted admin origin required'},{status:403});
  if(path==='/api/v1/admin/staff/evaluations')return qualityRead(request);
  return path==='/api/admin-auth'||path.startsWith('/api/admin-auth/')?secureAuthHandler(request):domain(request);
 };
 const nodeHandler=async(req,res)=>{
  const url=new URL(req.url,origin);if(!matched(url.pathname))return false;
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>65536){res.writeHead(413,{'content-type':'application/json'}).end('{"error":"Body too large"}');return true;}chunks.push(chunk);}
  const headers=new Headers();for(const [key,value]of Object.entries(req.headers))if(value!==undefined)for(const v of Array.isArray(value)?value:[value])headers.append(key,v);
  const response=await handle(new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)&&size?{body:Buffer.concat(chunks)}:{})}));
  res.statusCode=response.status;response.headers.forEach((value,key)=>{if(key!=='set-cookie')res.setHeader(key,value);});
  const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);
  res.end(Buffer.from(await response.arrayBuffer()));return true;
 };
 return {auth,db,handle,nodeHandler,evidence,assertRuntimeAllowed:context=>assertRuntimeAllowed(db,context),close:()=>db.close()};
 }catch(error){await db.close();throw error;}
}
