import {transactionalDatabase} from '../../services/api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/** Admin-only exact ledger units. No currency conversion, estimated spend, or customer allowance is inferred. */
export function createAdminBillingUsageLookup({adminDb,customerDb}){
 const admins=transactionalDatabase(adminDb),customers=transactionalDatabase(customerDb);
 return async function billingUsageLookup({admin,organizationId}={}){
  if(admin?.audience!=='botsteam-super-admin'||typeof admin.userId!=='string'||!admin.userId)fail(403,'ADMIN_USAGE_PERMISSION_REQUIRED');
  if(!uuid(organizationId))fail(422,'EXACT_ORGANIZATION_REQUIRED');
  return admins.transaction(async authTx=>{
   const permissions=(await authTx.query("SELECT permissions FROM botsteam_admin.grants WHERE user_id=$1 AND audience='botsteam-super-admin' AND active=true FOR SHARE",[admin.userId])).rows[0]?.permissions;
   if(!Array.isArray(permissions)||!['subscriptions:read','subscriptions:usage:read'].every(p=>permissions.includes(p)||permissions.includes('*')))fail(403,'ADMIN_USAGE_PERMISSION_REQUIRED');
   return customers.transaction(async tx=>{
    await tx.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);
    const accounts=(await tx.query(`WITH chosen AS (
     SELECT id,component,capacity,spent,reserved,revision,count(*) OVER() AS total_accounts
     FROM botsteam.usage_accounts WHERE organization_id=$1 ORDER BY id LIMIT 200
    ), reservations AS (
     SELECT e.account_id,e.reservation_key,
      max(e.amount) FILTER(WHERE e.kind='reserve') AS reserve_amount,
      max(e.amount) FILTER(WHERE e.kind='settle') AS settled_amount,
      count(*) FILTER(WHERE e.kind='release') AS release_count,max(e.amount) FILTER(WHERE e.kind='release') AS release_amount,
      count(*) FILTER(WHERE e.kind='correction') AS correction_count
     FROM botsteam.usage_events e JOIN chosen c ON c.id=e.account_id WHERE e.organization_id=$1 GROUP BY e.account_id,e.reservation_key
    ), totals AS (
     SELECT account_id,COALESCE(sum(settled_amount),0) AS ledger_spent,
      COALESCE(sum(CASE WHEN settled_amount IS NULL AND release_count=0 THEN reserve_amount ELSE 0 END),0) AS ledger_reserved,
      count(*) FILTER(WHERE reserve_amount IS NULL OR settled_amount>reserve_amount OR release_amount>0 OR (settled_amount IS NOT NULL AND release_count>0)) AS invalid_groups,
      COALESCE(sum(correction_count),0) AS correction_count
     FROM reservations GROUP BY account_id
    )
    SELECT c.id,c.component,c.revision::text,c.capacity::text,c.spent::text,c.reserved::text,c.total_accounts::text,
     COALESCE(t.ledger_spent,0)::text AS ledger_spent,COALESCE(t.ledger_reserved,0)::text AS ledger_reserved,
     COALESCE(t.invalid_groups,0)::text AS invalid_groups,COALESCE(t.correction_count,0)::text AS correction_count
    FROM chosen c LEFT JOIN totals t ON t.account_id=c.id ORDER BY c.id`,[organizationId])).rows;
    return {organizationId,readOnly:true,basis:'persisted-ledger-units',currency:null,monetaryCost:null,estimatedCost:null,costEvidence:'unavailable',totalAccounts:accounts[0]?.total_accounts??'0',truncated:BigInt(accounts[0]?.total_accounts??'0')>200n,accounts:accounts.map(r=>{
     const issues=[];if(BigInt(r.invalid_groups)>0n)issues.push('invalid-reservation-groups');if(BigInt(r.correction_count)>0n)issues.push('uninterpreted-correction-events');if(r.spent!==r.ledger_spent)issues.push('spent-ledger-mismatch');if(r.reserved!==r.ledger_reserved)issues.push('reserved-ledger-mismatch');
     return {id:r.id,component:/^[a-z0-9._:-]{1,80}$/i.test(r.component)?r.component:'unclassified',revision:r.revision,capacity:r.capacity,spent:r.spent,reserved:r.reserved,ledgerSpent:r.ledger_spent,ledgerReserved:r.ledger_reserved,integrity:issues.length?'requires-review':'matches-recorded-ledger',issues};
    })};
   });
  });
 };
}
