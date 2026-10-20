export {createConnectionLifecycle,connectionLifecycleMigration} from './lifecycle.mjs';
export {createScopedMarketplaceReadClientResolver} from './credentials.mjs';
export {connectionSlotsMigration,createVerifiedSlotBinder,loadCurrentAccountSlots} from './slots.mjs';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {withTenant} from '../data/index.mjs';
export const integrationMigration=readFileSync(new URL('./001_integrations.sql',import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
const fault=(status,code)=>Object.assign(Error(code),{status,code});
/** Registry is injected by the admin publication process, never populated from HTTP input.
 * db can be a pg Pool (recommended), or a dedicated pg Client. */
export function createIntegrationHandler({db,resolvePrincipal,registry=[],now=()=>Date.now(),allowedReturnOrigins=[],bindVerifiedSlot,connectionLifecycle}) {
 if(!db||typeof resolvePrincipal!=='function')throw Error('Integration dependencies required');
 const published=()=>registry.filter(x=>x.published===true);
 return async function handle(request){
  const request_id=randomUUID();const reply=(data,status=200,evidence_level='unverified')=>Response.json({data,error:null,metadata:{request_id,evidence_level}},{status});
  let client;
  try {
   const p=await resolvePrincipal(request);if(!p?.organization_id||!p.user_id)throw fault(401,'authentication_required');
   const member=p.memberships?.find(m=>m.organization_id===p.organization_id&&m.status==='active');if(!member)throw fault(403,'membership_required');
   const write=request.method!=='GET';if(write&&!['Owner','Organization Admin'].includes(member.role))throw fault(403,'owner_or_admin_required');
   if(!member.product_rights?.some(r=>['hosted-mcp','ai-staff'].includes(r)))throw fault(403,'product_entitlement_required');
   const path=new URL(request.url).pathname.replace(/^\/api\/v1\//,'').split('/');let body={};if(write){try{body=await request.json();}catch{throw fault(400,'invalid_json');}if(!body||Array.isArray(body)||typeof body!=='object')throw fault(400,'invalid_body');}
   if(path[0]==='integrations'&&request.method==='GET')return reply(published().map(e=>({id:e.id,name:e.name??e.id,description:e.description??'',regions:e.regions,capabilities:e.capabilities??[],evidence_level:e.adapter?.evidence_level??'unverified'})));
   if(connectionLifecycle&&request.method==='POST'&&(path[0]==='connection-tests'||(path[0]==='connections'&&path[2]==='reconnect'&&body.action==='refresh'))){const proof=await connectionLifecycle({principal:p,connectionId:path[0]==='connection-tests'?body.connection_id:path[1],operation:path[0]==='connection-tests'?'test':'refresh',expectedRevision:body.revision});return reply(proof,200,proof.evidence_level);}
   client=typeof db.connect==='function'?await db.connect():db;
   return await withTenant(client,p.organization_id,async c=>{
    const q=async(sql,args=[]) => (await c.query(sql,[p.organization_id,...args])).rows;
    const audit=async(action,id,evidence={})=>q('INSERT INTO botsteam.integration_activity(id,organization_id,actor_id,action,subject_id,evidence) VALUES($2,$1,$3,$4,$5,$6)',[randomUUID(),p.user_id,action,id,JSON.stringify(evidence)]);
    const connection=async id=>{const r=(await q('SELECT * FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 FOR UPDATE',[id]))[0];if(!r)throw fault(404,'connection_not_found');return r;};
    const entryFor=r=>{const e=published().find(e=>e.id===r.integration_id&&e.regions.includes(r.region));if(!e?.adapter)throw fault(409,'integration_unavailable');return e;};
    const begin=async(r,e)=>{const state=randomBytes(32).toString('base64url');const result=await e.adapter.beginAuthorization({state,region:r.region,connection_id:r.id});await q("UPDATE botsteam.integration_connections SET state='authorizing',auth_state_hash=$3,auth_expires_at=$4,updated_at=now() WHERE organization_id=$1 AND id=$2",[r.id,hash(state),new Date(now()+600000).toISOString()]);await audit('authorization_started',r.id);return reply({id:r.id,state:'authorizing',...result},201,e.adapter.evidence_level);};
    if(path[0]==='connections'){
     if(request.method==='GET')return reply(await q("SELECT c.id,c.integration_id,c.region,c.seller_id,c.marketplace_id,c.state,c.evidence,c.updated_at,c.revision::text AS revision,(SELECT json_build_object('outcome',h.outcome,'evidence_level',h.evidence_level,'observed_at',h.observed_at,'evidence_id',h.id,'revision',h.connection_revision::text) FROM botsteam.connection_health_evidence h WHERE h.organization_id=c.organization_id AND h.connection_id=c.id ORDER BY h.observed_at DESC,h.id DESC LIMIT 1) AS health FROM botsteam.integration_connections c WHERE c.organization_id=$1 ORDER BY c.updated_at DESC"));
     if(path.length===1&&request.method==='POST'){
      if(['verified','seller_id','marketplace_id','endpoint','access_token'].some(k=>k in body))throw fault(400,'trusted_identity_only');
      const e=published().find(e=>e.id===body.integration_id&&e.regions.includes(body.region));if(!e?.adapter?.beginAuthorization)throw fault(400,'integration_region_unavailable');
      if(body.return_url&&!allowedReturnOrigins.includes(new URL(body.return_url).origin))throw fault(400,'return_origin_denied');
      const id=randomUUID();await q("INSERT INTO botsteam.integration_connections(id,organization_id,integration_id,region,state,created_by) VALUES($2,$1,$3,$4,'pending',$5)",[id,e.id,body.region,p.user_id]);return begin({id,region:body.region},e);
     }
     const r=await connection(path[1]);const e=entryFor(r);
     if(path[2]==='reconnect'&&request.method==='POST')return begin(r,e);
     if(path[2]==='callback'&&request.method==='POST'){
      if(r.state!=='authorizing'||typeof body.state!=='string'||hash(body.state)!==r.auth_state_hash||new Date(r.auth_expires_at).getTime()<=now())throw fault(409,'authorization_state_invalid');
      await q("UPDATE botsteam.integration_connections SET auth_state_hash=NULL,auth_expires_at=NULL,state='verifying' WHERE organization_id=$1 AND id=$2",[r.id]);
      const proof=await e.adapter.completeAuthorization({code:body.code,region:r.region,connection_id:r.id});if(!proof?.seller_id||!proof.marketplace_id||!['fixture','live-read'].includes(proof.evidence_level))throw fault(409,'identity_proof_invalid');
      if((r.seller_id&&r.seller_id!==proof.seller_id)||(r.marketplace_id&&r.marketplace_id!==proof.marketplace_id))throw fault(409,'connection_identity_mismatch');
      if(proof.evidence_level==='live-read'&&typeof bindVerifiedSlot!=='function')throw fault(409,'verified_slot_binding_required');
      await q("UPDATE botsteam.integration_connections SET seller_id=$3,marketplace_id=$4,state=$5,evidence=$6,updated_at=now() WHERE organization_id=$1 AND id=$2",[r.id,proof.seller_id,proof.marketplace_id,proof.evidence_level==='fixture'?'fixture-connected':'connected',JSON.stringify(proof)]);if(proof.evidence_level==='live-read')await bindVerifiedSlot({client:c,organization_id:p.organization_id,actor_id:p.user_id,integration_id:r.integration_id,seller_id:proof.seller_id,marketplace_id:proof.marketplace_id,connection_id:r.id,proof});await audit('identity_observed',r.id,proof);return reply({id:r.id,...proof},200,proof.evidence_level);
     }
     if(path[2]==='revoke'&&request.method==='POST'){await q("UPDATE botsteam.integration_connections SET state='revoked',auth_state_hash=NULL,auth_expires_at=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2",[r.id]);await q('UPDATE botsteam.integration_clients SET revoked_at=now() WHERE organization_id=$1 AND account_ids ? $2',[r.id]);await audit('connection_revoked',r.id);return reply({id:r.id,state:'revoked',provider_revocation:'not_requested',local_access_revoked:true});}
     if(path[2]==='observe'&&request.method==='POST'){if(!['connected','fixture-connected'].includes(r.state))throw fault(409,'connection_not_active');const proof=await e.adapter.observe({connection:r});await audit('connection_observed',r.id,proof);return reply(proof,200,proof.evidence_level);}
    }
    if(path[0]==='tools'&&request.method==='GET')return reply(published().flatMap(e=>(e.tools??[]).filter(t=>t.published===true&&(['Owner','Organization Admin'].includes(member.role)||member.capabilities?.includes(t.scope))).map(t=>({id:t.id,version:t.version,scope:t.scope,name:t.name??t.id,risk:t.risk??'unclassified',integration_id:e.id}))));
    if(path[0]==='activity'&&request.method==='GET')return reply(await q('SELECT id,action,subject_id,evidence,created_at FROM botsteam.integration_activity WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 100'));
    if(path[0]==='connection-tests'&&request.method==='POST'){const r=await connection(body.connection_id);if(!['connected','fixture-connected'].includes(r.state))throw fault(409,'connection_not_active');const proof=await entryFor(r).adapter.test({connection:r});if(proof.read_only!==true)throw fault(409,'test_must_be_read_only');await audit('read_only_test',r.id,proof);return reply(proof,200,proof.evidence_level);}
    if(path[0]==='clients'){
     if(request.method==='GET')return reply(await q('SELECT id,name,scopes,account_ids,tool_versions,expires_at,revoked_at FROM botsteam.integration_clients WHERE organization_id=$1'));
     if(path[2]==='revoke'&&request.method==='POST'){const rows=await q('UPDATE botsteam.integration_clients SET revoked_at=now() WHERE organization_id=$1 AND id=$2 RETURNING id',[path[1]]);if(!rows.length)throw fault(404,'client_not_found');await audit('client_revoked',path[1]);return reply({id:path[1],revoked:true});}
     if(path.length===1&&request.method==='POST'){
      if(typeof body.name!=='string'||!body.name.trim()||body.name.length>120||!Array.isArray(body.account_ids)||!body.account_ids.length||!Array.isArray(body.scopes)||!body.scopes.length||!Array.isArray(body.tool_versions)||!body.tool_versions.length||!Number.isFinite(Date.parse(body.expires_at))||Date.parse(body.expires_at)<=now()||Date.parse(body.expires_at)>now()+30*86400000)throw fault(400,'invalid_grant');
      const accounts=[];for(const id of new Set(body.account_ids)){const r=await connection(id);if(r.state!=='connected'&&r.state!=='fixture-connected')throw fault(409,'account_not_connected');accounts.push(r);}
      const tools=accounts.flatMap(r=>entryFor(r).tools??[]).filter(t=>t.published===true);if(body.scopes.some(s=>!tools.some(t=>t.scope===s))||body.tool_versions.some(v=>!tools.some(t=>`${t.id}@${t.version}`===v&&body.scopes.includes(t.scope))))throw fault(403,'unpublished_scope_or_version');
      const id=randomUUID(),token=randomBytes(32).toString('base64url');await q('INSERT INTO botsteam.integration_clients(id,organization_id,name,token_hash,scopes,account_ids,tool_versions,expires_at,created_by) VALUES($2,$1,$3,$4,$5,$6,$7,$8,$9)',[id,body.name,hash(token),JSON.stringify(body.scopes),JSON.stringify(body.account_ids),JSON.stringify(body.tool_versions),body.expires_at,p.user_id]);await audit('client_granted',id);return reply({id,token,expires_at:body.expires_at},201);
     }
    }
    throw fault(404,'route_not_found');
   });
  }catch(e){return Response.json({data:null,error:{code:e.code??'integration_failure',message:e.status?e.message:'Integration request failed'},metadata:{request_id}},{status:e.status??(e.code==='23505'?409:500)});}finally{if(client&&client!==db&&typeof client.release==='function')client.release();}
 };
}

/** Gateway credential resolver. Re-checks expiry, local revocation and every bound account on each call.
 * Caller must supply organization from trusted endpoint routing, never a token claim. */
export async function resolveIntegrationClient({db,organization_id,token,now=Date.now()}) {
 if(typeof token!=='string'||token.length<32||!Number.isFinite(now))return null;
 const c=typeof db.connect==='function'?await db.connect():db;
 try{return await withTenant(c,organization_id,async client=>{
  const grant=(await client.query('SELECT * FROM botsteam.integration_clients WHERE organization_id=$1 AND token_hash=$2 AND revoked_at IS NULL AND expires_at>$3',[organization_id,hash(token),new Date(now).toISOString()])).rows[0];if(!grant)return null;
  for(const id of grant.account_ids){const r=(await client.query("SELECT state FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 AND state IN ('connected','fixture-connected')",[organization_id,id])).rows[0];if(!r)return null;}
  return {id:grant.id,organization_id,scopes:grant.scopes,account_ids:grant.account_ids,tool_versions:grant.tool_versions,expires_at:grant.expires_at};
 });}finally{if(c!==db)c.release();}
}
