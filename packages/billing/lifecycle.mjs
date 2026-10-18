import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {withTenant} from '../data/index.mjs';
import {prices} from './index.mjs';
export const billingLifecycleMigration=readFileSync(new URL('./003_lifecycle.sql',import.meta.url),'utf8');
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/** Adapter verifies the original bytes and resolves only processor-owned subscription identities. */
export async function receiveInvoiceWebhook(db,{rawBody,headers,adapter,resolveBinding,eventRecordId=randomUUID(),invoiceId=randomUUID()}){
 if(typeof adapter?.verifyInvoiceEvent!=='function'||typeof resolveBinding!=='function')fail(503,'processor_unconfigured');
 let e;try{e=await adapter.verifyInvoiceEvent(rawBody,headers);}catch{fail(400,'invalid_signature');}
 if(!e||!['id','processorAccount','externalSubscriptionId','externalInvoiceId'].every(k=>typeof e[k]==='string'&&e[k].length>0)||!Number.isSafeInteger(e.sequence)||e.sequence<1||!Number.isSafeInteger(e.amount)||e.amount<0||!['open','paid','payment-failed','void'].includes(e.kind)||!Number.isFinite(Date.parse(e.observedAt)))fail(400,'invalid_invoice_event');
 const binding=await resolveBinding({processorAccount:e.processorAccount,externalSubscriptionId:e.externalSubscriptionId});if(!binding)fail(400,'unknown_subscription');
 return withTenant(db,binding.organizationId,async c=>{
 const s=(await c.query('SELECT * FROM botsteam.subscriptions WHERE organization_id=$1 AND id=$2 FOR UPDATE',[binding.organizationId,binding.subscriptionId])).rows[0];
 if(!s||s.processor_account!==e.processorAccount||s.external_subscription_id!==e.externalSubscriptionId)fail(400,'binding_mismatch');
 const previous=(await c.query('SELECT * FROM botsteam.invoice_events WHERE processor_account=$1 AND external_event_id=$2',[e.processorAccount,e.id])).rows[0];
 if(previous){const invoice=(await c.query('SELECT external_invoice_id FROM botsteam.invoices WHERE organization_id=$1 AND id=$2',[binding.organizationId,previous.invoice_id])).rows[0];if(invoice?.external_invoice_id!==e.externalInvoiceId||Number(previous.processor_sequence)!==e.sequence||previous.event_kind!==e.kind||previous.currency!==e.currency||Number(previous.amount)!==e.amount||new Date(previous.observed_at).getTime()!==Date.parse(e.observedAt))fail(409,'event_conflict');return {state:'duplicate'};}
 let invoice=(await c.query('SELECT * FROM botsteam.invoices WHERE organization_id=$1 AND processor_account=$2 AND external_invoice_id=$3 FOR UPDATE',[binding.organizationId,e.processorAccount,e.externalInvoiceId])).rows[0];
 if(invoice&&invoice.subscription_id!==s.id)fail(409,'invoice_binding_mismatch');
 const price=prices[s.pending_price_id&&Date.parse(e.observedAt)>=new Date(s.pending_effective_at).getTime()?s.pending_price_id:s.price_id];
 const amount=invoice?Number(invoice.amount):price?.amount*s.quantity,currency=invoice?.currency??price?.currency;
 if(!Number.isSafeInteger(amount)||e.amount!==amount||e.currency!==currency)fail(400,'invoice_amount_mismatch');
 const stale=invoice&&e.sequence<=Number(invoice.processor_sequence);
 if(invoice&&e.sequence===Number(invoice.processor_sequence))fail(409,'sequence_conflict');
 if(!invoice){invoice={id:invoiceId};await c.query('INSERT INTO botsteam.invoices(id,organization_id,subscription_id,processor_account,external_invoice_id,currency,amount,state,processor_sequence,observed_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[invoice.id,binding.organizationId,s.id,e.processorAccount,e.externalInvoiceId,e.currency,e.amount,e.kind,e.sequence,e.observedAt,s.created_by]);}
 else if(!stale)await c.query('UPDATE botsteam.invoices SET state=$3,processor_sequence=$4,observed_at=$5,revision=revision+1 WHERE organization_id=$1 AND id=$2',[binding.organizationId,invoice.id,e.kind,e.sequence,e.observedAt]);
 await c.query('INSERT INTO botsteam.invoice_events(id,organization_id,invoice_id,processor_account,external_event_id,processor_sequence,event_kind,disposition,currency,amount,observed_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[eventRecordId,binding.organizationId,invoice.id,e.processorAccount,e.id,e.sequence,e.kind,stale?'stale':'applied',e.currency,e.amount,e.observedAt,s.created_by]);
 return {state:stale?'stale':'applied',invoice_id:invoice.id};});
}
export function createBillingHandler({db,resolvePrincipal,invoiceAdapter,resolveBinding,clock=()=>new Date()}){
 return async request=>{try{const path=new URL(request.url).pathname;
 if(request.method==='POST'&&/\/billing\/webhooks\/invoices$/.test(path))return Response.json({data:await receiveInvoiceWebhook(db,{rawBody:Buffer.from(await request.arrayBuffer()),headers:request.headers,adapter:invoiceAdapter,resolveBinding})});
 if(request.method!=='GET'||! /\/billing\/(invoices|subscriptions)$/.test(path))fail(404,'not_found');
 const p=await resolvePrincipal(request);if(!p)fail(401,'UNAUTHENTICATED');
 const data=await withTenant(db,p.organization_id,async c=>{const membership=(await c.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[p.organization_id,p.user_id])).rows[0];if(!['owner','billing'].includes(membership?.role))fail(403,'billing_role_denied');
 return (await c.query(path.endsWith('/invoices')?'SELECT id,subscription_id,currency,amount,state,observed_at,revision FROM botsteam.invoices WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200':'SELECT id,price_id,quantity,state,period_end,grace_until,pending_price_id,pending_effective_at,revision FROM botsteam.subscriptions WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200',[p.organization_id])).rows;});
 return Response.json({data,request_id:randomUUID(),observed_at:clock().toISOString(),evidence_refs:[]});
 }catch(e){return Response.json({error:{code:e.code??'billing_request_failed'}},{status:e.status??(e.code==='23505'?409:400)});}};
}
