import {PublicationQueue} from './publication-queue.js';
import {digest} from './index.js';
import {freezeIntent} from '../../policy/index.mjs';
import {validateApprovalInTransaction} from '../../data/index.mjs';
import {createTrustedGateway} from '../../../services/gateway/trusted-service.js';

/** Server composition only. Adapter selection and current authority are supplied by the
 * host, never HTTP input. evaluateCurrentAuthority owns connection consent, scopes,
 * revocation, policy and entitlement checks in the supplied SQL transaction.
 * Provider adapters expose dispatch(payload) and independent observe({snapshot,receipt}).
 * No adapter means held; a claimed/uncertain job is never silently requeued.
 */
export function createPublicationWorker({db,pool,registry,evaluateCurrentAuthority,resolveAdapter,clock=()=>new Date()}){
 if(typeof resolveAdapter!=='function'||typeof evaluateCurrentAuthority!=='function')throw Error('Trusted publication dependencies required');
 const requireBinding=async(tx,tenant,intentId)=>{
  await tx.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);
  await tx.query("SELECT set_config('app.organization_id',$1,true)",[tenant]);
  const publication=(await tx.query("SELECT payload,state FROM commerce.workspace_record WHERE tenant_id=$1 AND kind='publication' AND id=$2 FOR SHARE",[tenant,intentId])).rows[0];
  const local=publication?.payload;
  const central=local&&(await tx.query('SELECT snapshot,digest,canonical_bytes,created_by,logical_effect_key FROM botsteam.intents WHERE organization_id=$1 AND id=$2 FOR SHARE',[tenant,local.central_intent_id])).rows[0];
  if(!central||publication.state!=='awaiting-approval')throw Error('Central publication intent required');
  const frozen=freezeIntent(central.snapshot),s=frozen.snapshot;
  if(Date.parse(s.expiry)<=clock().getTime())throw Error('Publication intent expired');
  if(central.digest!==local.central_digest||frozen.digest!==central.digest||frozen.bytes!==central.canonical_bytes||s.tenant!==tenant||s.intent_id!==intentId||central.logical_effect_key!==intentId||s.operation!=='marketplace.publish'||s.payload.draft_id!==local.draft_id||s.payload.draft_revision!==local.draft_revision||digest(s.payload.listing)!==local.digest||digest(local.payload)!==local.digest)throw Error('Exact central publication binding required');
  const draft=(await tx.query("SELECT revision,state,payload FROM commerce.workspace_record WHERE tenant_id=$1 AND kind='draft' AND id=$2 FOR SHARE",[tenant,local.draft_id])).rows[0];
  if(!draft||draft.state!=='reviewed'||Number(draft.revision)!==local.draft_revision||digest(draft.payload)!==local.digest)throw Error('Current reviewed publication required');
  const listing=s.payload.listing,t=listing.target;
  if(t?.org!==tenant||Object.entries(t).some(([key,value])=>s.target[key]!==value)||digest(s.sources)!==digest(listing.source_refs))throw Error('Exact target and source binding required');
  if(!Array.isArray(s.sources)||!s.sources.length)throw Error('Publication sources required');
  for(const ref of s.sources){const source=(await tx.query('SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2 FOR SHARE',[tenant,ref.source_id])).rows[0];if(!source||Number(source.revision)!==ref.revision)throw Error('Current publication source required');}
  return {central,snapshot:s};
 };
 const authority=async args=>{
  const {client,organizationId,actorId,snapshot}=args;
  const {central}=await requireBinding(client,organizationId,snapshot.intent_id);
  if(central.created_by!==actorId||central.digest!==freezeIntent(snapshot).digest)return {decision:'deny'};
  const member=(await client.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[organizationId,actorId])).rows[0];
  if(!member||!['owner','admin','member'].includes(member.role))return {decision:'deny'};
  const slot=(await client.query('SELECT provider,verified_seller_id,marketplace_id,assigned FROM botsteam.slots WHERE organization_id=$1 AND id=$2 FOR SHARE',[organizationId,snapshot.target.slotId])).rows[0];
  const tool=registry.get(snapshot.tool_id,snapshot.tool_version);
  if(!slot?.assigned||slot.provider!==snapshot.target.provider||slot.verified_seller_id!==snapshot.target.seller||slot.marketplace_id!==snapshot.target.marketplace||!tool?.published||tool.risk!=='write'||tool.provider!==slot.provider||tool.operation!==snapshot.operation||tool.schemaVersion!==snapshot.tool_input_schema_hash||tool.connectorVersion!==snapshot.connector_version)return {decision:'deny'};
  registry.validate(snapshot.tool_id,snapshot.tool_version,snapshot.payload);
  return evaluateCurrentAuthority(args);
 };
 const load=async(tx,tenant,intentId)=>{
  const binding=await requireBinding(tx,tenant,intentId);
  const approval=(await tx.query('SELECT id FROM botsteam.approvals WHERE organization_id=$1 AND intent_id=$2 ORDER BY id',[tenant,intentId])).rows;
  // Multiple approvals require an explicit host choice; never guess which grant to spend.
  if(approval.length!==1)throw Error('One exact publication approval required');
  return {...binding,approvalId:approval[0].id,actorId:binding.central.created_by};
 };
 const validate=async({tenant_id:tenant,intent_id:intentId,actor_id:actorId,tx})=>{
  const b=await load(tx,tenant,intentId),s=b.snapshot;
  if(actorId!==undefined&&actorId!==b.actorId)throw Error('Publication actor binding required');
  const authorizeEffect=async args=>{const p=await authority(args);return p?.decision==='allow'&&p.policyVersion===args.snapshot.policy_version;};
  await validateApprovalInTransaction(tx,{organizationId:tenant,approvalId:b.approvalId,actorId:b.actorId,digest:b.central.digest,operation:s.operation,policyVersion:s.policy_version,toolVersion:s.tool_version,connectorVersion:s.connector_version,schemaHash:s.tool_input_schema_hash,toolPublished:registry.get(s.tool_id,s.tool_version)?.published===true,authorizeEffect,now:clock()});
  return true;
 };
 const queue=new PublicationQueue({db,grantDispatch:validate,validateDispatch:validate,clock:()=>clock().getTime()});
 return {queue,async runOne({tenant}){
  // Resolve adapters before taking a lease. A host without a certified provider stays held.
  const adapter=await resolveAdapter({tenant});
  if(typeof adapter?.dispatch!=='function'||typeof adapter?.observe!=='function')return {state:'held',reason:'provider-adapter-unavailable'};
  const claim=await queue.claim({tenant});if(!claim)return {state:'idle'};
  let observation;
  const {journal}=createTrustedGateway({pool,registry,evaluateCurrentAuthority:authority,clock,observeEffect:async args=>{observation=await adapter.observe(args);return observation;}});
  try{
   const b=await queue.scoped(tenant,tx=>load(tx,tenant,claim.intent_id));
   const input={organizationId:tenant,actorId:b.actorId,logicalEffectKey:claim.intent_id,intent:b.snapshot,approvalId:b.approvalId};
   const dispatched=await journal.execute(input,payload=>adapter.dispatch(payload));
   const verified=await journal.reconcile(input);
   // Submission acknowledgments cannot supply readback. Only independent observation
   // accepted by the durable journal may promote a listing to verified-live.
   const receipt={status:verified.state==='verified-observed'?'live':dispatched.result?.status,readBack:verified.state==='verified-observed'?observation.readBack:undefined,evidenceRef:verified.evidenceRef,providerReceipt:dispatched.result};
   return {job_id:claim.job_id,...await queue.recordOutcome({tenant,jobId:claim.job_id,leaseToken:claim.lease_token,receipt})};
  }catch(error){
   // Even failures before/after provider acknowledgment remain held for reconciliation.
   try{await queue.recordOutcome({tenant,jobId:claim.job_id,leaseToken:claim.lease_token,receipt:{status:'unknown',reason:'dispatch-or-verification-incomplete'}});}catch{}
   return {job_id:claim.job_id,state:'unknown',reason:error.message};
  }
 }};
}
