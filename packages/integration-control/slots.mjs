import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const connectionSlotsMigration=readFileSync(new URL('./004_connection_slots.sql',import.meta.url),'utf8');
const fail=code=>{throw Object.assign(Error(code),{code,status:409});};
/** Called inside the callback's tenant transaction; entitlements use this same connection. */
export function createVerifiedSlotBinder({loadEntitlements}) {
 if(typeof loadEntitlements!=='function')throw Error('Current transactional entitlement loader required');
 return async({client,organization_id,actor_id,connection_id,integration_id,seller_id,marketplace_id,proof})=>{
  const org=await client.query('SELECT id FROM botsteam.organizations WHERE organization_id=$1 FOR UPDATE',[organization_id]);
  if(org.rows.length!==1)fail('organization_not_found');
  const connection=(await client.query('SELECT * FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 FOR UPDATE',[organization_id,connection_id])).rows[0];
  if(!connection||connection.state!=='connected'||connection.integration_id!==integration_id||connection.seller_id!==seller_id||connection.marketplace_id!==marketplace_id||connection.evidence?.evidence_level!=='live-read'||proof?.evidence_level!=='live-read'||proof.seller_id!==seller_id||proof.marketplace_id!==marketplace_id)fail('verified_connection_required');
  const bound=await loadCurrentAccountSlots({client,organization_id,account_ids:[connection_id]});
  if(bound.length===1)return bound[0];
  const prior=(await client.query('SELECT slot_id FROM botsteam.integration_connection_slots WHERE organization_id=$1 AND connection_id=$2',[organization_id,connection_id])).rows[0];
  if(prior)fail('slot_binding_identity_mismatch');
  const entitlements=await loadEntitlements(client,organization_id);
  const capacity=entitlements?.sharedSlotCapacity;
  if(!Number.isSafeInteger(capacity)||capacity<1)fail('slot_capacity_exhausted');
  const existing=(await client.query('SELECT * FROM botsteam.slots WHERE organization_id=$1 AND provider=$2 AND verified_seller_id=$3 AND marketplace_id=$4 FOR UPDATE',[organization_id,integration_id,seller_id,marketplace_id])).rows[0];
  if(!existing?.assigned){
   const count=(await client.query('SELECT count(*) AS count FROM botsteam.slots WHERE organization_id=$1 AND assigned=true',[organization_id])).rows[0];
   if(Number(count.count)>=capacity)fail('slot_capacity_exhausted');
  }
  const slot_id=existing?.id??randomUUID();
  if(existing&&!existing.assigned)await client.query('UPDATE botsteam.slots SET assigned=true,revision=revision+1 WHERE organization_id=$1 AND id=$2',[organization_id,slot_id]);
  if(!existing)await client.query('INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,assigned,created_by) VALUES($1,$2,$3,$4,$5,true,$6)',[slot_id,organization_id,integration_id,seller_id,marketplace_id,actor_id]);
  await client.query('INSERT INTO botsteam.integration_connection_slots(organization_id,connection_id,slot_id,created_by) VALUES($1,$2,$3,$4)',[organization_id,connection_id,slot_id,actor_id]);
  return (await loadCurrentAccountSlots({client,organization_id,account_ids:[connection_id]}))[0];
 };
}
/** Current SQL authority: caller has already opened a tenant transaction. Never maps fixtures. */
export async function loadCurrentAccountSlots({client,organization_id,account_ids}) {
 if(!Array.isArray(account_ids)||!account_ids.length)return [];
 return (await client.query(`SELECT s.*,c.id AS connection_id FROM botsteam.integration_connection_slots b
 JOIN botsteam.integration_connections c ON c.organization_id=b.organization_id AND c.id=b.connection_id
 JOIN botsteam.slots s ON s.organization_id=b.organization_id AND s.id=b.slot_id
 WHERE b.organization_id=$1 AND c.id=ANY($2::uuid[]) AND c.state='connected'
 AND c.evidence->>'evidence_level'='live-read' AND s.assigned=true
 AND s.provider=c.integration_id AND s.verified_seller_id=c.seller_id AND s.marketplace_id=c.marketplace_id`,[organization_id,[...new Set(account_ids)]])).rows;
}
