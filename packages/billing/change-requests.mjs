import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
import {prices,readEntitlementsInTransaction} from './index.mjs';
export const billingChangeRequestsMigration=readFileSync(new URL('./004_change_requests.sql',import.meta.url),'utf8');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
function input(body){
 if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).some(k=>!['requestId','subscriptionId','expectedRevision','kind','targetPriceId','reason'].includes(k))||!uuid(body.requestId)||!uuid(body.subscriptionId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1||!['cancellation','downgrade'].includes(body.kind)||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>2000)fail(422,'invalid_change_request');
 if(body.kind==='cancellation'&&body.targetPriceId!=null||body.kind==='downgrade'&&typeof body.targetPriceId!=='string')fail(422,'invalid_target_price');
 return {requestId:body.requestId.toLowerCase(),subscriptionId:body.subscriptionId.toLowerCase(),expectedRevision:body.expectedRevision,kind:body.kind,targetPriceId:body.targetPriceId??null,reason:body.reason.trim()};
}
const safe=r=>({id:r.id,subscription_id:r.subscription_id,subscription_revision:Number(r.subscription_revision),kind:r.kind,state:r.state,snapshot:r.snapshot,created_at:r.created_at,providerMutation:false,scheduled:false});
/** Immutable requests for review only; no processor API or subscription mutation exists. */
export function createBillingChangeRequestsHandler({db,resolvePrincipal,clock=()=>new Date()}){
 const database=transactionalDatabase(db);
 return async request=>{try{
  if(new URL(request.url).pathname!=='/api/v1/billing/change-requests')fail(404,'not_found');
  if(!['GET','POST'].includes(request.method))fail(405,'method_not_allowed');
  const p=await resolvePrincipal(request);if(!uuid(p?.organization_id)||!uuid(p?.user_id))fail(401,'UNAUTHENTICATED');
  let body;if(request.method==='POST'){if(request.headers.get('content-type')?.split(';')[0]!=='application/json')fail(415,'json_required');const reader=request.body?.getReader();if(!reader)fail(400,'body_required');let size=0,parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>10000){await reader.cancel();fail(413,'body_too_large');}parts.push(value);}}finally{reader.releaseLock();}try{body=input(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts))));}catch(e){if(e.status)throw e;fail(400,'invalid_json');}}
  let replay=false;
  const result=await database.transaction(async c=>{
   await c.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
   const member=(await c.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[p.organization_id,p.user_id])).rows[0];
   if(!['owner','billing'].includes(member?.role))fail(403,'billing_role_denied');
   if(request.method==='GET')return (await c.query('SELECT * FROM botsteam.billing_change_requests WHERE organization_id=$1 ORDER BY created_at DESC,id DESC LIMIT 200',[p.organization_id])).rows.map(safe);
   const subscription=(await c.query('SELECT * FROM botsteam.subscriptions WHERE organization_id=$1 AND id=$2 FOR UPDATE',[p.organization_id,body.subscriptionId])).rows[0];if(!subscription)fail(404,'subscription_not_found');
   const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
   const previous=(await c.query('SELECT * FROM botsteam.billing_change_requests WHERE organization_id=$1 AND id=$2',[p.organization_id,body.requestId])).rows[0];
   if(previous){if(previous.actor_id!==p.user_id||previous.request_digest!==digest)fail(409,'request_conflict');replay=true;return safe(previous);}
   if(Number(subscription.revision)!==body.expectedRevision)fail(409,'subscription_revision_conflict');
   if(!['active','grace','suspended'].includes(subscription.state))fail(409,'subscription_not_changeable');
   const current=prices[subscription.price_id],target=body.targetPriceId?prices[body.targetPriceId]:null;if(!current||current.interval!=='month')fail(409,'current_price_unavailable');
   if(body.kind==='downgrade'&&(!target||target.product!==current.product||target.currency!==current.currency||target.interval!==current.interval||target.amount>=current.amount))fail(422,'invalid_downgrade');
   const snapshot={subscription:{id:subscription.id,revision:Number(subscription.revision),price_id:subscription.price_id,quantity:subscription.quantity,state:subscription.state,period_end:subscription.period_end,pending_price_id:subscription.pending_price_id,pending_effective_at:subscription.pending_effective_at},currentPrice:current,targetPrice:target,entitlements:await readEntitlementsInTransaction(c,p.organization_id),requestingRole:member.role,reason:body.reason,providerMutation:false,scheduled:false};
   const row=(await c.query('INSERT INTO botsteam.billing_change_requests(id,organization_id,subscription_id,actor_id,kind,request_digest,subscription_revision,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[body.requestId,p.organization_id,subscription.id,p.user_id,body.kind,digest,subscription.revision,JSON.stringify(snapshot)])).rows[0];return safe(row);
  });
  return Response.json({data:result,replayed:replay,observed_at:clock().toISOString()},{status:request.method==='POST'&&!replay?201:200,headers:{'cache-control':'no-store'}});
 }catch(e){return Response.json({error:{code:e.code&&e.status?e.code:e.code==='23505'?'request_conflict':'change_request_unavailable'}},{status:e.status??(e.code==='23505'?409:503),headers:{'cache-control':'no-store'}});}};
}
