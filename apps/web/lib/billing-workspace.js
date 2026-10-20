const unwrap=value=>value?.data??value;
export const billingReadPaths=Object.freeze(['billing','billing/subscriptions','billing/invoices']);
export async function loadBillingWorkspace(request){
 const results=await Promise.allSettled(billingReadPaths.map(path=>request(path)));
 const values=results.map(result=>result.status==='fulfilled'?unwrap(result.value):null);
 const overview=values[0];
 return {prices:Array.isArray(overview?.prices)?overview.prices:[],productRights:Array.isArray(overview?.product_rights)?overview.product_rights:null,subscriptions:Array.isArray(values[1])?values[1]:Array.isArray(overview?.subscriptions)?overview.subscriptions:null,invoices:Array.isArray(values[2])?values[2]:null,proof:typeof overview?.proof==='string'?overview.proof:null,checkoutAvailable:overview?.checkout_available===true,errors:results.flatMap((r,i)=>r.status==='rejected'?[{path:billingReadPaths[i],message:r.reason?.message??'Read unavailable'}]:[]),usage:null};
}
export function billingAmount(amount,currency){return Number.isSafeInteger(amount)&&typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?`${currency} ${amount.toLocaleString('en-US')} minor units`:'Amount not supplied';}
export function billingProposal({subscription,prices,action,targetPriceId,reason}){
 if(!subscription?.id||!Number.isInteger(Number(subscription.revision))||Number(subscription.revision)<1)throw Error('Refresh and choose a versioned subscription.');
 if(!['review-downgrade','review-cancellation'].includes(action)||typeof reason!=='string'||!reason.trim()||reason.length>2000)throw Error('Choose a review action and provide a reason.');
 const current=prices.find(p=>p.id===subscription.price_id);if(!current)throw Error('Current published price is unavailable.');
 let target=null;if(action==='review-downgrade'){target=prices.find(p=>p.id===targetPriceId);if(!target||target.id===current.id||target.product!==current.product||target.currency!==current.currency||target.interval!==current.interval||!Number.isSafeInteger(target.amount)||target.amount>=current.amount)throw Error('Choose a lower published price for the same product, currency and interval.');}
 return Object.freeze({state:'local-draft',action,subscriptionId:subscription.id,expectedRevision:Number(subscription.revision),currentPriceId:current.id,targetPriceId:target?.id??null,reason:reason.trim(),effectiveAt:subscription.period_end??null,persisted:false,submitted:false});
}

export async function submitBillingProposal(request,proposal,{requestId,confirmed}={}){
 if(confirmed!==true||!proposal||proposal.state!=='local-draft'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId??''))throw Error('Confirm the exact proposal before submitting.');
 const body={requestId,subscriptionId:proposal.subscriptionId,expectedRevision:proposal.expectedRevision,kind:proposal.action==='review-cancellation'?'cancellation':'downgrade',reason:proposal.reason,...(proposal.action==='review-downgrade'?{targetPriceId:proposal.targetPriceId}:{})};
 const result=unwrap(await request('billing/change-requests','POST',body));
 if(result?.id!==requestId||result?.subscription_id!==proposal.subscriptionId||result?.state!=='awaiting-review'||result?.providerMutation!==false||result?.scheduled!==false)throw Error('No saved review receipt was confirmed. Refresh saved requests before retrying.');
 return result;
}
