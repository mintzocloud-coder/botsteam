import {freezeIntent} from '../../policy/index.mjs';
import {digest} from './index.js';
const demand=(condition,message)=>{if(!condition)throw Error(message);};
/** Trusted server composition only. resolveSlot must verify assigned slot/provider authority;
 * contract supplies published tool/manifest versions, bounds, expiry and provider state.
 * Neither callback nor contract may be derived from a submitted HTTP body.
 */
export function createCommerceCentralIntentAdapter({createCentralIntent,resolveSlot,contract}){
 demand(typeof createCentralIntent==='function'&&typeof resolveSlot==='function'&&typeof contract==='function','Trusted central intent dependencies required');
 return async ({principal,intent,descriptor,tx})=>{
  demand(tx?.query&&descriptor?.kind==='marketplace.publish','Publishing descriptor required');
  demand(principal.organization_id===principal.tenant_id&&principal.user_id===principal.actor_id,'Verified central principal binding required');
  const row=(await tx.query("SELECT revision,state,payload FROM commerce.workspace_record WHERE tenant_id=$1 AND kind='draft' AND id=$2 FOR SHARE",[principal.tenant_id,descriptor.draft_id])).rows[0];
  demand(row?.state==='reviewed'&&Number(row.revision)===descriptor.draft_revision&&digest(row.payload)===descriptor.snapshot_digest&&digest(descriptor.snapshot)===descriptor.snapshot_digest&&intent.digest===descriptor.snapshot_digest&&intent.draft_id===descriptor.draft_id&&intent.draft_revision===descriptor.draft_revision&&intent.tenant_id===principal.tenant_id,'Current reviewed draft binding required');
  const payload=row.payload;
  demand(Array.isArray(payload.source_refs)&&payload.source_refs.length>0,'Source provenance required');
  for(const ref of payload.source_refs){const source=(await tx.query('SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2 FOR SHARE',[principal.tenant_id,ref.source_id])).rows[0];demand(source&&Number(source.revision)===ref.revision,'Current source revision required');}
  const target=payload.target;
  demand(target?.org===principal.tenant_id&&descriptor.slot?.tenant_id===principal.tenant_id&&descriptor.slot.provider===target.provider&&descriptor.slot.seller_id===target.seller&&descriptor.slot.marketplace===target.marketplace,'Target descriptor binding required');
  const slot=await resolveSlot({tx,principal,target});
  demand(slot?.verified===true&&slot.assigned===true&&typeof slot.id==='string'&&slot.id&&slot.tenant_id===principal.tenant_id&&slot.provider===target.provider&&slot.seller_id===target.seller&&slot.marketplace===target.marketplace,'Verified assigned target slot required');
  const configuration=await contract({tx,principal,slot,draft:row});
  demand(configuration?.risk==='marketplace-write','Finance and non-marketplace writes denied');
  const {risk,...metadata}=configuration;
  const frozen=freezeIntent({...metadata,operation:'marketplace.publish',digest_profile:'BT-APPROVAL-JCS-1',intent_id:intent.id,tenant:principal.tenant_id,target:{...target,slotId:slot.id},sources:payload.source_refs.map(ref=>({...ref})),payload:{draft_id:descriptor.draft_id,draft_revision:descriptor.draft_revision,listing:payload},manifest:[{id:descriptor.draft_id,revision:descriptor.draft_revision}]});
  demand(Date.parse(frozen.snapshot.expiry)>Date.now(),'Future intent expiry required');
  await tx.query("SELECT set_config('app.organization_id',$1,true)",[principal.organization_id]);
  const result=await createCentralIntent(tx,principal,frozen.snapshot);
  demand(result?.intent_id===intent.id&&result.digest===frozen.digest&&result.state==='awaiting-approval','Central immutable intent binding required');
  return {central_intent_id:result.intent_id,central_digest:result.digest,state:result.state};
 };
}
