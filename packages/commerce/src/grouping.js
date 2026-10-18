async function verifySources(tx,tenant,refs) {
 if(!Array.isArray(refs)||refs.length===0||refs.length>200||new Set(refs.map(r=>r.sourceId)).size!==refs.length)throw new Error('Exact source membership required');
 for(const ref of refs){if(typeof ref.sourceId!=='string'||!Number.isSafeInteger(ref.revision)||ref.revision<1)throw new Error('Source revision required');const row=(await tx.query(`SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2 FOR SHARE`,[tenant,ref.sourceId])).rows[0];if(!row||Number(row.revision)!==ref.revision)throw new Error('Stale or unscoped source');}
}
export class GroupingReviews {
 constructor(db){this.db=db;}
 async propose({tenant,reviewId,groups,evidence,sourceRefs}) {
  if(typeof tenant!=='string'||!tenant||typeof reviewId!=='string'||!reviewId||!Array.isArray(groups)||!groups.length||!Array.isArray(evidence)||!evidence.length)throw new Error('Grouping evidence required');
  const members=groups.flatMap(g=>g.sourceIds??[]);if(new Set(members).size!==members.length||members.length!==sourceRefs.length||members.some(id=>!sourceRefs.some(r=>r.sourceId===id)))throw new Error('Grouping must cover exact source membership');
  return this.db.transaction(async tx=>{await verifySources(tx,tenant,sourceRefs);await tx.query(`INSERT INTO commerce.grouping_review(tenant_id,review_id,state,proposed,evidence,source_refs) VALUES($1,$2,'review',$3,$4,$5)`,[tenant,reviewId,JSON.stringify(groups),JSON.stringify(evidence),JSON.stringify(sourceRefs)]);return {reviewId,revision:1,state:'review'};});
 }
 async confirm({tenant,reviewId,expectedRevision,actor}) {
  if(typeof actor!=='string'||!actor)throw new Error('Authenticated review actor required');
  return this.db.transaction(async tx=>{
   const row=(await tx.query(`SELECT * FROM commerce.grouping_review WHERE tenant_id=$1 AND review_id=$2 FOR UPDATE`,[tenant,reviewId])).rows[0];
   if(!row||Number(row.revision)!==expectedRevision)throw new Error('Stale grouping review');
   await verifySources(tx,tenant,row.source_refs);
   await tx.query(`UPDATE commerce.grouping_review SET state='confirmed',confirmed_by=$3 WHERE tenant_id=$1 AND review_id=$2`,[tenant,reviewId,actor]);
   return {reviewId,revision:expectedRevision,state:'confirmed'};
  });
 }
}
