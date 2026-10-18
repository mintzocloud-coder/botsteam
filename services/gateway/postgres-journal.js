import { randomUUID } from 'node:crypto';
import { freezeIntent } from '../../packages/policy/index.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Requires a pg.Pool compatible dedicated connection, never a shared query client.
 * Trusted callbacks MUST consult current server-side grants/policies and persisted approvals.
 * Approval callback binds a consumption to this same logicalEffectKey, allowing only proven-absence retry. */
export class PostgresExecutionJournal {
 constructor({pool,authorizeEffect,authorizeApproval,observeEffect,clock=()=>new Date(),leaseMs=60000}){if(typeof pool?.connect!=='function'||[authorizeEffect,authorizeApproval,observeEffect].some(f=>typeof f!=='function')||!Number.isSafeInteger(leaseMs)||leaseMs<1)throw Error('durable journal authority adapters required');Object.assign(this,{pool,authorizeEffect,authorizeApproval,observeEffect,clock,leaseMs});}
 async transaction(org,work){if(!uuid.test(org))throw Error('invalid tenant');const c=await this.pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.organization_id',$1,true)",[org]);const value=await work(c);await c.query('COMMIT');return value;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 now(){const now=this.clock();if(!(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error('invalid clock');return now;}
 async claim({organizationId,actorId,logicalEffectKey,intent,approvalId=null}){
  const frozen=freezeIntent(intent),s=frozen.snapshot,now=this.now(),leaseToken=randomUUID();
  if(s.tenant!==organizationId||s.intent_id!==logicalEffectKey||!actorId||Date.parse(s.expiry)<=now.getTime())throw Error('intent scope/expiry denied');
  return this.transaction(organizationId,async client=>{
   if(await this.authorizeEffect({client,organizationId,actorId,snapshot:s})!==true)throw Error('current policy revoked or denied');
   const existing=await client.query('SELECT * FROM botsteam_gateway.effects WHERE organization_id=$1 AND effect_key=$2 FOR UPDATE',[organizationId,logicalEffectKey]);
   const row=existing.rows[0];if(row&&(row.digest!==frozen.digest||row.canonical_bytes!==frozen.bytes||row.approval_id!==approvalId))throw Error('logical key bound to another intent');
   if(row&&row.state!=='absence-proved')throw Error(row.state==='dispatching'||row.state==='unknown-effect'?'reconcile before retry':'effect already recorded');
   if(await this.authorizeApproval({client,organizationId,actorId,snapshot:s,digest:frozen.digest,logicalEffectKey,approvalId,retry:!!row})!==true)throw Error('current approval denied');
   // Policy rechecked after approval reservation, immediately before durable dispatch marker.
   if(await this.authorizeEffect({client,organizationId,actorId,snapshot:s})!==true)throw Error('current policy revoked or denied');
   const leaseUntil=new Date(now.getTime()+this.leaseMs);
   if(row)await client.query("UPDATE botsteam_gateway.effects SET state='dispatching',lease_token=$3,lease_until=$4,updated_at=$5,revision=revision+1 WHERE organization_id=$1 AND effect_key=$2",[organizationId,logicalEffectKey,leaseToken,leaseUntil,now]);
   else {const inserted=await client.query("INSERT INTO botsteam_gateway.effects(organization_id,effect_key,digest,snapshot,canonical_bytes,tool_version,connector_version,policy_version,state,lease_token,lease_until,updated_at,approval_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'dispatching',$9,$10,$11,$12) ON CONFLICT DO NOTHING RETURNING effect_key",[organizationId,logicalEffectKey,frozen.digest,JSON.stringify(s),frozen.bytes,s.tool_version,s.connector_version,s.policy_version,leaseToken,leaseUntil,now,approvalId]);if(inserted.rows.length!==1)throw Error('concurrent effect claim; reconcile before retry');}
   return {organizationId,logicalEffectKey,leaseToken,digest:frozen.digest,snapshot:s};
  });
 }
 async finish(claim,state,receipt){if(!['effect-recorded','unknown-effect'].includes(state))throw Error('independent observation required');return this.transaction(claim.organizationId,async c=>{const result=await c.query("UPDATE botsteam_gateway.effects SET state=$4,receipt=$5,updated_at=$6,revision=revision+1 WHERE organization_id=$1 AND effect_key=$2 AND lease_token=$3 AND state='dispatching' RETURNING effect_key",[claim.organizationId,claim.logicalEffectKey,claim.leaseToken,state,receipt===undefined?null:JSON.stringify(receipt),this.now()]);if(result.rows.length!==1)throw Error('dispatch lease lost; reconciliation required');});}
 async execute(input,adapter){const claim=await this.claim(input);try{const result=await adapter(structuredClone(claim.snapshot.payload));await this.finish(claim,'effect-recorded',result);return {state:'effect-recorded',result};}catch(error){try{await this.finish(claim,'unknown-effect');}catch{}throw error;}}
 /** Reopening/lease expiry is uncertainty, never permission to repeat a provider write. */
 async recoverExpired(organizationId){return this.transaction(organizationId,async c=>(await c.query("UPDATE botsteam_gateway.effects SET state='unknown-effect',updated_at=$2,revision=revision+1 WHERE organization_id=$1 AND state='dispatching' AND lease_until <= $2 RETURNING effect_key",[organizationId,this.now()])).rows);}
 async reconcile({organizationId,actorId,logicalEffectKey}){return this.transaction(organizationId,async client=>{
  const result=await client.query('SELECT * FROM botsteam_gateway.effects WHERE organization_id=$1 AND effect_key=$2 FOR UPDATE',[organizationId,logicalEffectKey]);const row=result.rows[0];if(!row||!['unknown-effect','effect-recorded'].includes(row.state))throw Error('effect not reconcilable');const frozen=freezeIntent(row.snapshot);if(frozen.digest!==row.digest||frozen.bytes!==row.canonical_bytes)throw Error('corrupt effect intent');
  if(await this.authorizeEffect({client,organizationId,actorId,snapshot:frozen.snapshot,reconciliation:true})!==true)throw Error('reconciliation authority denied');
  const observation=await this.observeEffect({client,organizationId,actorId,snapshot:frozen.snapshot,receipt:row.receipt});if(!observation?.evidenceRef||!['absent','matches','ambiguous'].includes(observation.status))throw Error('independent observation required');
  const state=observation.status==='absent'?'absence-proved':observation.status==='matches'?'verified-observed':'unknown-effect';await client.query('UPDATE botsteam_gateway.effects SET state=$3,evidence_ref=$4,updated_at=$5,revision=revision+1 WHERE organization_id=$1 AND effect_key=$2',[organizationId,logicalEffectKey,state,observation.evidenceRef,this.now()]);return {state,evidenceRef:observation.evidenceRef};
 });}
}
