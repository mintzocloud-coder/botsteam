import {transactionalDatabase} from '../../services/api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/**
 * Supply a dedicated privileged server reader connection with cross-tenant SELECT grants.
 * This module neither creates nor impersonates production roles and never disables RLS.
 * Caller must freshly resolve admin grants and pass their authoritative permissions.
 * Customer runtime connections scoped by tenant are not suitable for this adapter.
 */
export function createAdminReadModels({customerDb}){
 const db=transactionalDatabase(customerDb);
 const authorize=(admin,section)=>{
  if(!admin||typeof admin.userId!=='string'||!admin.userId||admin.audience!=='botsteam-super-admin'||!Array.isArray(admin.permissions)||!admin.permissions.some(p=>p==='*'||p===`${section}:read`))fail(403,'ADMIN_PERMISSION_REQUIRED');
 };
 const filter=organizationId=>{if(organizationId!==undefined&&!uuid(organizationId))fail(422,'INVALID_ORGANIZATION_ID');return organizationId??null;};
 async function customerLookup({admin,organizationId}={}){
  authorize(admin,'customers');const tenant=filter(organizationId);
  return db.transaction(async tx=>(await tx.query(`
   WITH selected AS (SELECT id,created_at,revision FROM botsteam.organizations WHERE ($1::uuid IS NULL OR id=$1) ORDER BY created_at DESC,id LIMIT 200)
   SELECT o.id AS organization_id,o.created_at,o.revision,
    (SELECT count(*)::integer FROM botsteam.memberships m WHERE m.organization_id=o.id AND m.active=true) AS active_member_count,
    COALESCE((SELECT jsonb_object_agg(t.state,t.count) FROM (SELECT state,count(*)::integer AS count FROM bt_tasks WHERE organization_id=o.id GROUP BY state) t),'{}'::jsonb) AS task_state_counts
   FROM selected o ORDER BY o.created_at DESC,o.id`,[tenant])).rows);
 }
 async function subscriptionLookup({admin,organizationId}={}){
  authorize(admin,'subscriptions');const tenant=filter(organizationId);
  return db.transaction(async tx=>(await tx.query(`SELECT id,organization_id,price_id,quantity,state,period_end,grace_until,pending_price_id,pending_effective_at,created_at,revision FROM botsteam.subscriptions WHERE ($1::uuid IS NULL OR organization_id=$1) ORDER BY created_at DESC,id LIMIT 200`,[tenant])).rows);
 }
 async function operationsLookup({admin,organizationId}={}){
  authorize(admin,'operations');const tenant=filter(organizationId);
  return db.transaction(async tx=>(await tx.query(`
   WITH selected AS (SELECT id FROM botsteam.organizations WHERE ($1::uuid IS NULL OR id=$1) ORDER BY id LIMIT 200)
   SELECT o.id AS organization_id,
    COALESCE((SELECT jsonb_object_agg(t.state,t.count) FROM (SELECT state,count(*)::integer AS count FROM bt_tasks WHERE organization_id=o.id GROUP BY state) t),'{}'::jsonb) AS task_state_counts,
    (SELECT count(*)::integer FROM bt_task_outbox q WHERE q.organization_id=o.id AND q.published_at IS NULL) AS pending_task_event_count,
    (SELECT count(*)::integer FROM bt_tasks t WHERE t.organization_id=o.id AND t.state='queued') AS queued_task_count,
    (SELECT min(q.created_at) FROM bt_task_outbox q WHERE q.organization_id=o.id AND q.published_at IS NULL) AS oldest_pending_task_event_at
   FROM selected o ORDER BY o.id`,[tenant])).rows);
 }
 return {customerLookup,subscriptionLookup,operationsLookup};
}
