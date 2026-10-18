/** A dedicated checked-out connection is required; never pass a shared pool. */
export async function withTenant(client, organizationId, work) {
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId))throw Error('Invalid organization');
 await client.query('BEGIN');
 try {await client.query("SELECT set_config('app.organization_id', $1, true)",[organizationId]);const result=await work(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}
}
/** Atomic reserve + append-only event. Unique key rejects duplicate logical reservations. */
export async function reserveUsage(client,{organizationId,accountId,reservationKey,eventId,actorId,amount}) {
 if(typeof amount!=='bigint'||amount<0n)throw Error('Invalid amount');
 return withTenant(client,organizationId,async c=>{
  const updated=await c.query('UPDATE botsteam.usage_accounts SET reserved=reserved+$3, revision=revision+1 WHERE organization_id=$1 AND id=$2 AND capacity-spent-reserved >= $3 RETURNING id',[organizationId,accountId,amount.toString()]);
  if(updated.rows.length!==1)throw Error('Capacity exhausted or account denied');
  await c.query("INSERT INTO botsteam.usage_events(id,organization_id,account_id,reservation_key,kind,amount,created_by) VALUES($1,$2,$3,$4,'reserve',$5,$6)",[eventId,organizationId,accountId,reservationKey,amount.toString(),actorId]);
 });
}
/** Locks the capacity account before checking settlement, preventing double settlement. */
export async function finishUsage(client,{organizationId,accountId,reservationKey,eventId,actorId,actual,release=false}) {
 if(typeof actual!=='bigint'||actual<0n||(release&&actual!==0n))throw Error('Invalid actual usage');
 return withTenant(client,organizationId,async c=>{
  const account=await c.query('SELECT id FROM botsteam.usage_accounts WHERE organization_id=$1 AND id=$2 FOR UPDATE',[organizationId,accountId]);if(account.rows.length!==1)throw Error('Account denied');
  const events=await c.query('SELECT kind,amount FROM botsteam.usage_events WHERE organization_id=$1 AND account_id=$2 AND reservation_key=$3',[organizationId,accountId,reservationKey]);
  const reserved=events.rows.find(e=>e.kind==='reserve');if(!reserved||events.rows.some(e=>e.kind==='settle'||e.kind==='release')||actual>BigInt(reserved.amount))throw Error('Reservation invalid or already settled');
  await c.query('UPDATE botsteam.usage_accounts SET reserved=reserved-$3,spent=spent+$4,revision=revision+1 WHERE organization_id=$1 AND id=$2',[organizationId,accountId,reserved.amount,actual.toString()]);
  await c.query('INSERT INTO botsteam.usage_events(id,organization_id,account_id,reservation_key,kind,amount,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[eventId,organizationId,accountId,reservationKey,release?'release':'settle',actual.toString(),actorId]);
 });
}
/** The caller supplies verified authentication; authorization is checked against current DB membership. */
export async function recordApproval(client,{organizationId,intentId,approverId,approvalId,nonce,now=new Date()}) {
 if(!Number.isFinite(now.getTime()))throw Error('Invalid clock');
 return withTenant(client,organizationId,async c=>{
  const members=await c.query("SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true",[organizationId,approverId]);if(!members.rows.some(x=>['owner','admin'].includes(x.role)))throw Error('Approver denied');
  const intents=await c.query('SELECT snapshot FROM botsteam.intents WHERE organization_id=$1 AND id=$2',[organizationId,intentId]);const snapshot=intents.rows[0]?.snapshot;
  if(!snapshot||Date.parse(snapshot.expiry)<=now.getTime())throw Error('Intent unavailable or expired');
  await c.query('INSERT INTO botsteam.approvals(id,organization_id,intent_id,approver_id,nonce,expires_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$4)',[approvalId,organizationId,intentId,approverId,nonce,snapshot.expiry]);
 });
}
export async function consumeApproval(client,args){return withTenant(client,args.organizationId,c=>consumeApprovalInTransaction(c,args));}
/** Caller MUST own a scoped transaction; this helper never commits it. */
export async function validateApprovalInTransaction(c,{organizationId,approvalId,consumptionId,actorId,digest,toolVersion,connectorVersion,schemaHash,operation,policyVersion,toolPublished,authorizeEffect,now=new Date()}) {
 if(!Number.isFinite(now.getTime())||typeof authorizeEffect!=='function')throw Error('Current authority check required');
 if(toolPublished!==true)throw Error('Approved tool is unavailable');

  const rows=await c.query('SELECT a.expires_at,a.approver_id,i.snapshot,i.digest,i.canonical_bytes FROM botsteam.approvals a JOIN botsteam.intents i ON i.organization_id=a.organization_id AND i.id=a.intent_id WHERE a.organization_id=$1 AND a.id=$2 FOR UPDATE OF a',[organizationId,approvalId]);
  const r=rows.rows[0];
  if(r){const membership=await c.query("SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE",[organizationId,r.approver_id]);if(!membership.rows.some(x=>['owner','admin'].includes(x.role))||await authorizeEffect({client:c,organizationId,actorId,snapshot:r.snapshot})!==true)throw Error('Current authority denied');}
  if(!r||new Date(r.expires_at).getTime()<=now.getTime()||r.digest!==digest||r.snapshot.operation!==operation||r.snapshot.policy_version!==policyVersion||r.snapshot.tool_version!==toolVersion||r.snapshot.connector_version!==connectorVersion||r.snapshot.tool_input_schema_hash!==schemaHash)throw Error('Approval invalid or held');
  const {freezeIntent}=await import('../policy/index.mjs');const frozen=freezeIntent(r.snapshot);if(frozen.digest!==r.digest||frozen.bytes!==r.canonical_bytes)throw Error('Corrupt intent');
  return frozen.snapshot;

}

export async function consumeApprovalInTransaction(c,args){const snapshot=await validateApprovalInTransaction(c,args);await c.query('INSERT INTO botsteam.approval_consumptions(id,organization_id,approval_id,created_by) VALUES($1,$2,$3,$4)',[args.consumptionId,args.organizationId,args.approvalId,args.actorId]);return snapshot;}
