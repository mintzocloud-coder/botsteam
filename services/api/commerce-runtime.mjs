import {randomUUID} from 'node:crypto';
import {createCentralIntent as foundationCreateCentralIntent} from '../../packages/control/index.mjs';
import {createCommerceCentralIntentAdapter} from '../../packages/commerce/src/central-intent.js';
const requireValue=(value,message)=>{if(!value)throw Error(message);};
/** Trusted server composition. Observation evidence is supplied only by a configured
 * adapter: {verified:true,observedAt:<epoch-ms>,state:<JSON object>,evidence_refs:[...]}.
 */
export function createPublishedCommerceOptions({registry,resolveAdapter,clock=Date.now}={}){
 requireValue(typeof registry?.list==='function'&&typeof registry?.commerceContract==='function'&&typeof resolveAdapter==='function'&&typeof clock==='function','Published registry and trusted adapter resolver required');
 return {createCentralIntent:createCommerceCentralIntentAdapter({
  createCentralIntent:foundationCreateCentralIntent,
  resolveSlot:async({tx,principal,target})=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[principal.organization_id]);
   const rows=(await tx.query('SELECT id,organization_id,provider,verified_seller_id,marketplace_id,assigned FROM botsteam.slots WHERE organization_id=$1 AND provider=$2 AND verified_seller_id=$3 AND marketplace_id=$4 AND assigned=true FOR SHARE',[principal.organization_id,target.provider,target.seller,target.marketplace])).rows;
   requireValue(rows.length===1,'Unique assigned verified marketplace slot required');const slot=rows[0];
   return {id:slot.id,tenant_id:slot.organization_id,provider:slot.provider,seller_id:slot.verified_seller_id,marketplace:slot.marketplace_id,assigned:slot.assigned===true,verified:true};
  },
  contract:async({principal,slot,draft})=>{
   const tools=await registry.list({kind:'tools',organizationId:principal.organization_id});
   requireValue(Array.isArray(tools),'Published tools unavailable');
   const selected=tools.filter(tool=>tool.published===true&&tool.operation==='marketplace.publish'&&tool.connectorId===slot.provider);
   requireValue(selected.length===1,'Unique published marketplace publishing tool required');
   const tool=selected[0],contract=await registry.commerceContract({organizationId:principal.organization_id,toolId:tool.toolId,connectorId:slot.provider,operation:'marketplace.publish'});
   requireValue(contract?.risk==='marketplace-write'&&contract.operation==='marketplace.publish'&&contract.tool_id===tool.toolId&&contract.tool_version===tool.version&&contract.registry_release_id===tool.id,'Current published publishing contract required');
   requireValue(Number.isSafeInteger(contract.approval_timeout_seconds)&&contract.approval_timeout_seconds>0&&contract.approval_timeout_seconds<=86400,'Bounded published approval timeout required');
   const adapter=await resolveAdapter({connectorId:slot.provider,version:contract.connector_version,toolId:tool.toolId,releaseId:tool.id});
   requireValue(typeof adapter?.observeExpectedState==='function','Trusted provider state observer unavailable');
   const observation=await adapter.observeExpectedState({slot,draft});const now=clock();
   requireValue(Number.isSafeInteger(now)&&observation?.verified===true&&Number.isSafeInteger(observation.observedAt)&&observation.observedAt<=now&&now-observation.observedAt<=60000&&observation.state&&typeof observation.state==='object'&&!Array.isArray(observation.state)&&Array.isArray(observation.evidence_refs)&&observation.evidence_refs.length>0&&observation.evidence_refs.every(ref=>typeof ref==='string'&&ref.length>0),'Current verified provider state evidence required');
   const {approval_timeout_seconds,...metadata}=contract;
   return {...metadata,manifest_id:randomUUID(),expiry:new Date(now+Math.min(approval_timeout_seconds,86400)*1000).toISOString(),expected_provider_state:{state:observation.state,observed_at:observation.observedAt,evidence_refs:observation.evidence_refs}};
  }
 })};
}
