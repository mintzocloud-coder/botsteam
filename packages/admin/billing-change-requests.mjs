import {transactionalDatabase} from '../../services/api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/** Dedicated privileged customer reader only: no RLS bypass is created here.
 * An exact organization and a fresh scoped admin grant are mandatory.
 * No reviewer decision or processor mutation is inferred from reading a request.
 */
export function createAdminBillingChangeRequestLookup({adminDb,customerDb}){
 const admins=transactionalDatabase(adminDb),customers=transactionalDatabase(customerDb);
 return async function billingChangeRequestLookup({admin,organizationId}={}){
  if(!admin||admin.audience!=='botsteam-super-admin'||typeof admin.userId!=='string'||!admin.userId)fail(403,'ADMIN_BILLING_REVIEW_REQUIRED');
  if(!uuid(organizationId))fail(422,'EXACT_ORGANIZATION_REQUIRED');
  return admins.transaction(async authTx=>{
   const grant=(await authTx.query("SELECT permissions FROM botsteam_admin.grants WHERE user_id=$1 AND audience='botsteam-super-admin' AND active=true FOR SHARE",[admin.userId])).rows[0];
   const permissions=grant?.permissions;
   if(!Array.isArray(permissions)||!['subscriptions:read','subscriptions:change-requests:read'].every(p=>permissions.includes(p)||permissions.includes('*')))fail(403,'ADMIN_BILLING_REVIEW_REQUIRED');
   const items=await customers.transaction(async tx=>{
    await tx.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);
    return (await tx.query(`SELECT r.id,r.organization_id,r.subscription_id,r.subscription_revision,r.kind,r.state,r.created_at,
      r.snapshot->>'reason' AS reason,r.snapshot->'currentPrice' AS requested_current_price,r.snapshot->'targetPrice' AS requested_target_price,
      s.price_id AS current_price_id,s.state AS current_subscription_state,s.revision AS current_subscription_revision
     FROM botsteam.billing_change_requests r JOIN botsteam.subscriptions s ON s.organization_id=r.organization_id AND s.id=r.subscription_id
     WHERE r.organization_id=$1 ORDER BY r.created_at DESC,r.id DESC LIMIT 200`,[organizationId])).rows.map(row=>({...row,subscription_revision:Number(row.subscription_revision),current_subscription_revision:Number(row.current_subscription_revision),current:row.state==='awaiting-review'&&Number(row.subscription_revision)===Number(row.current_subscription_revision),providerMutation:false,scheduled:false}));
   });
   return {organizationId,items,readOnly:true,reviewDecisionEnabled:false,providerMutation:false,scheduled:false};
  });
 };
}
