/** Requires query() plus transaction() (PGlite or pgPoolAdapter). Caller establishes authenticated tenant context. */
export class SqlCommerceRepository {
 constructor(client) { this.client=client; }
 async reserve(target,intentId) {
  const args=[target.org,target.provider,target.seller,target.marketplace,target.sku,intentId];
  if(args.some(v=>typeof v!=='string'||!v.trim())) throw new Error('Reservation identity required');
  const result=await this.client.query(`INSERT INTO commerce.listing_reservation(tenant_id,provider,seller_id,marketplace,sku,intent_id)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant_id,provider,seller_id,marketplace,sku) DO UPDATE
   SET intent_id=commerce.listing_reservation.intent_id RETURNING intent_id,state`,args);
  return {acquired:result.rows[0].intent_id===intentId,intentId:result.rows[0].intent_id,state:result.rows[0].state};
 }
 async reviseSource({tenant,sourceId,expectedRevision,kind,content}) {
  if(!['edit','delete','late-media'].includes(kind)) throw new Error('Invalid source change');
  if(typeof tenant!=='string'||!tenant||typeof sourceId!=='string'||!sourceId||!Number.isSafeInteger(expectedRevision)||expectedRevision<1) throw new Error('Source identity/revision required');
  return this.client.transaction(async tx=>{
   const next=await tx.query(`UPDATE commerce.source_record SET revision=revision+1,content=$4 WHERE tenant_id=$1 AND source_id=$2 AND revision=$3 RETURNING revision`,[tenant,sourceId,expectedRevision,JSON.stringify(content)]);
   if(!next.rows.length) throw new Error('Stale or unauthorized source revision');
   const revision=Number(next.rows[0].revision);
   await tx.query(`INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,$3,$4,$5)`,[tenant,sourceId,revision,kind,JSON.stringify(content)]);
   return {sourceId,revision};
  });
 }
}
