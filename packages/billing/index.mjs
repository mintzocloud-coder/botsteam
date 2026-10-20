import {withTenant} from '../data/index.mjs';
export const prices=Object.freeze(Object.fromEntries([
 ['mcp-monthly-v1','hosted-mcp','USD',900,'month',1],['slot-monthly-v1','shared-slot','USD',500,'month',0],['staff-business-v1','ai-staff','INR',499900,'month',1],['staff-growth-v1','ai-staff','INR',1499900,'month',1],['assisted-setup-v1','setup','INR',999900,'once',0]
].map(([id,product,currency,amount,interval,baseSlots])=>[id,Object.freeze({id,version:1,product,currency,amount,interval,baseSlots})])));
export function quote(priceIds){const totals=new Map();for(const id of priceIds){const p=prices[id];if(!p)throw Error('Unpublished price');const total=(totals.get(p.currency)??0)+p.amount;if(!Number.isSafeInteger(total))throw Error('Quote overflow');totals.set(p.currency,total);}return [...totals].map(([currency,amount])=>({currency,amount}));}
export function rights(subscriptions){return [...new Set(subscriptions.filter(x=>x.state==='active'&&['ai-staff','hosted-mcp'].includes(x.product)).map(x=>x.product))].sort();}
/** Raw bytes/signature verification is exclusively the injected official processor adapter's job. */
export async function receiveWebhook(client,{rawBody,headers,adapter,resolveBinding,eventRecordId,actorId}){
 if(typeof adapter?.verifyAndNormalize!=='function'||typeof resolveBinding!=='function')throw Error('Verified adapter required');
 const event=await adapter.verifyAndNormalize(rawBody,headers);if(!event||typeof event.id!=='string'||!event.id||!Number.isSafeInteger(event.sequence)||event.sequence<1||!['paid','payment-failed','suspended','cancelled'].includes(event.kind)||!Number.isFinite(Date.parse(event.observedAt)))throw Error('Invalid verified processor event');
 const binding=await resolveBinding({processorAccount:event.processorAccount,externalSubscriptionId:event.externalSubscriptionId});if(!binding)throw Error('Unknown subscription binding');
 return withTenant(client,binding.organizationId,async c=>{
  const current=(await c.query('SELECT * FROM botsteam.subscriptions WHERE organization_id=$1 AND id=$2 FOR UPDATE',[binding.organizationId,binding.subscriptionId])).rows[0];if(!current||current.processor_account!==event.processorAccount||current.external_subscription_id!==event.externalSubscriptionId)throw Error('Binding mismatch');
  const duplicate=await c.query('SELECT id FROM botsteam.billing_events WHERE processor_account=$1 AND external_event_id=$2',[event.processorAccount,event.id]);if(duplicate.rows.length)return {state:'duplicate'};
  const stale=event.sequence<=Number(current.processor_sequence);
  await c.query('INSERT INTO botsteam.billing_events(id,organization_id,subscription_id,processor_account,external_event_id,processor_sequence,event_kind,disposition,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[eventRecordId,binding.organizationId,current.id,event.processorAccount,event.id,event.sequence,event.kind,stale?'stale':'applied',actorId]);if(stale)return {state:'stale'};
  const applyPending=event.kind==='paid'&&current.pending_price_id&&Date.parse(event.observedAt)>=new Date(current.pending_effective_at).getTime();
  const selectedPrice=applyPending?current.pending_price_id:current.price_id;const p=prices[selectedPrice];if(!p||event.currency!==p.currency||event.amount!==p.amount*current.quantity)throw Error('Verified payment differs from exact price');
  let state=event.kind==='paid'?'active':event.kind==='payment-failed'?'grace':event.kind==='cancelled'?'cancelled':'suspended';
  if(event.kind==='paid'&&!Number.isFinite(Date.parse(event.periodEnd)))throw Error('Missing verified paid period');
  const graceUntil=state==='grace'?new Date(Date.parse(event.observedAt)+72*3600_000).toISOString():null;
  await c.query('UPDATE botsteam.subscriptions SET state=$3,processor_sequence=$4,period_end=COALESCE($5,period_end),grace_until=$6,price_id=$7,pending_price_id=CASE WHEN $8 THEN NULL ELSE pending_price_id END,pending_effective_at=CASE WHEN $8 THEN NULL ELSE pending_effective_at END,revision=revision+1 WHERE organization_id=$1 AND id=$2',[binding.organizationId,current.id,state,event.sequence,event.periodEnd??null,graceUntil,selectedPrice,Boolean(applyPending)]);
  return {state,product:p.product,rights:state==='active'?[p.product]:[]};
 });
}
export async function scheduleDowngrade(client,{organizationId,subscriptionId,priceId,retainedSlotIds,actorId}){
 const p=prices[priceId];if(!p||p.interval!=='month'||!Array.isArray(retainedSlotIds)||new Set(retainedSlotIds).size!==retainedSlotIds.length)throw Error('Invalid downgrade');
 return withTenant(client,organizationId,async c=>{const current=(await c.query('SELECT * FROM botsteam.subscriptions WHERE organization_id=$1 AND id=$2 FOR UPDATE',[organizationId,subscriptionId])).rows[0];if(!current||prices[current.price_id]?.product!==p.product||p.amount>prices[current.price_id].amount||!current.period_end)throw Error('Invalid product downgrade');
 const others=(await c.query("SELECT price_id,quantity FROM botsteam.subscriptions WHERE organization_id=$1 AND id<>$2 AND state='active'",[organizationId,subscriptionId])).rows;const capacity=Math.max(p.baseSlots,...others.map(x=>prices[x.price_id]?.baseSlots??0))+others.filter(x=>prices[x.price_id]?.product==='shared-slot').reduce((n,x)=>n+x.quantity,0);if(retainedSlotIds.length>capacity)throw Error('Retained slots exceed renewal capacity');
 const slots=await c.query('SELECT id FROM botsteam.slots WHERE organization_id=$1 AND assigned=true',[organizationId]);if(retainedSlotIds.some(id=>!slots.rows.some(s=>s.id===id)))throw Error('Unowned retained slot');
 await c.query('UPDATE botsteam.subscriptions SET pending_price_id=$3,retained_slot_ids=$4,pending_effective_at=period_end,revision=revision+1 WHERE organization_id=$1 AND id=$2',[organizationId,subscriptionId,priceId,JSON.stringify(retainedSlotIds)]);return {effectiveAt:current.period_end,retainedSlotIds,actorId};});
}

export async function suspendExpiredGrace(client,{organizationId,now=new Date()}){if(!Number.isFinite(now.getTime()))throw Error('Invalid clock');return withTenant(client,organizationId,async c=>(await c.query("UPDATE botsteam.subscriptions SET state='suspended',revision=revision+1 WHERE organization_id=$1 AND state='grace' AND grace_until<=$2 RETURNING id",[organizationId,now.toISOString()])).rows.map(x=>x.id));}

export async function readEntitlementsInTransaction(c,organizationId){const rows=(await c.query("SELECT price_id,quantity FROM botsteam.subscriptions WHERE organization_id=$1 AND state='active'",[organizationId])).rows;const subscriptions=rows.map(r=>({...prices[r.price_id],quantity:r.quantity}));if(subscriptions.some(p=>!p.id))throw Error('Unknown stored price');return {productRights:rights(subscriptions.map(p=>({product:p.product,state:'active'}))),sharedSlotCapacity:Math.max(0,...subscriptions.map(p=>p.baseSlots))+subscriptions.filter(p=>p.product==='shared-slot').reduce((sum,p)=>sum+p.quantity,0),commercialEvidence:'fixture-packaging-pending-DEP-07'};}
export async function readEntitlements(client,organizationId){return withTenant(client,organizationId,c=>readEntitlementsInTransaction(c,organizationId));}
export {createCheckoutQuote,activateCheckoutReceipt} from './checkout.mjs';
export {billingLifecycleMigration,receiveInvoiceWebhook,createBillingHandler} from './lifecycle.mjs';

export {billingChangeRequestsMigration,createBillingChangeRequestsHandler} from './change-requests.mjs';
