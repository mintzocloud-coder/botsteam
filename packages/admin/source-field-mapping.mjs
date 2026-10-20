import {releaseDigest} from './controls.mjs';
import {createListingSchemaResolver} from './listing-schema.mjs';
import {digest} from '../commerce/src/index.js';
const text=v=>typeof v==='string'&&v.trim().length>0;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(ref,source)=>object(ref)&&ref.sourceId===source.source_id&&ref.revision===Number(source.revision)&&ref.digest===digest(source.content);
/** Current reviewed registry authority, bound to exact tenant, schema and immutable source. */
export function createSourceFieldMappingResolver({adminDb,now=()=>new Date()}){
 if(!adminDb?.query)throw Error('Admin publication database required');
 const schemaResolver=createListingSchemaResolver({adminDb,now});
 return async function resolveSourceFieldMapping({principal,target,source,tx}){
  const schema=await schemaResolver({principal,target});if(!schema||!source?.content)return null;
  const rows=(await adminDb.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section='registry:templates' AND state='published' ORDER BY id")).rows;
  const matches=[],current=new Date(now()).getTime();if(!Number.isFinite(current))return null;
  for(const row of rows){const b=row.body;
   if(!object(b)||b.purpose!=='source-field-mapping'||!text(b.version)||!text(row.created_by)||!text(row.reviewer)||row.created_by===row.reviewer||!Array.isArray(b.tenantIds)||!b.tenantIds.length||!b.tenantIds.every(text)||!b.tenantIds.includes(principal.tenant_id)||b.providerId!==target.provider||b.marketplace!==target.marketplace||b.category!==target.category||b.schemaRevision!==schema.revision||!exact(b.sourceRef,source)||!object(b.fields)||!Object.keys(b.fields).length||!Object.keys(b.fields).every(k=>Object.hasOwn(schema.properties??schema.fields,k))||!Array.isArray(b.evidence)||!b.evidence.length)continue;
   let valid=true;
   for(const e of b.evidence){if(!text(e?.id)){valid=false;break;}const proof=(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];
    if(!proof||proof.passed!==true||proof.kind!=='templates'||proof.release_id!==row.id||proof.release_digest!==releaseDigest(b)||!/^[a-f0-9]{64}$/.test(proof.proof_digest)||!text(proof.verifier_id)||[row.created_by,row.reviewer].includes(proof.verifier_id)||!Number.isFinite(Date.parse(proof.created_at))||Date.parse(proof.created_at)>current||!Number.isFinite(Date.parse(proof.expires_at))||Date.parse(proof.expires_at)<=current){valid=false;break;}}
   if(!valid)continue;
   const mapping={revision:JSON.stringify([row.id,b.version,releaseDigest(b)]),fields:structuredClone(b.fields)};
   if(Array.isArray(source.content.items)){
    const items=source.content.items,refs=b.memberRefs,g=b.groupingReview;
    if(!tx?.query||!items.length||!Array.isArray(refs)||refs.length!==items.length||new Set(refs.map(r=>r.sourceId)).size!==refs.length||!object(g)||!text(g.reviewId)||!Number.isSafeInteger(g.revision))continue;
    const review=(await tx.query('SELECT revision,state,proposed,source_refs,confirmed_by FROM commerce.grouping_review WHERE tenant_id=$1 AND review_id=$2 FOR SHARE',[principal.tenant_id,g.reviewId])).rows[0];
    if(!review||Number(review.revision)!==g.revision||review.state!=='confirmed'||!text(review.confirmed_by)||!Array.isArray(review.proposed)||review.proposed.length!==1||!Array.isArray(review.proposed[0].sourceIds)||review.proposed[0].sourceIds.length!==refs.length||!refs.every(r=>review.proposed[0].sourceIds.includes(r.sourceId))||!Array.isArray(review.source_refs)||review.source_refs.length!==refs.length||!refs.every(r=>review.source_refs.some(s=>s.sourceId===r.sourceId&&s.revision===r.revision)))continue;
    mapping.memberSources=[];
    for(let i=0;i<items.length;i++){const item=items[i],ref=refs[i];if(item.source_id!==ref.sourceId||Number(item.source_revision)!==ref.revision){valid=false;break;}
     const member=(await tx.query('SELECT r.source_id,r.revision,r.content FROM commerce.source_revision r JOIN commerce.source_record s ON s.tenant_id=r.tenant_id AND s.source_id=r.source_id AND s.revision=r.revision WHERE r.tenant_id=$1 AND r.source_id=$2 AND r.revision=$3 FOR SHARE OF s',[principal.tenant_id,ref.sourceId,ref.revision])).rows[0];if(!member||!exact(ref,member)){valid=false;break;}mapping.memberSources.push(member);}
    if(!valid)continue;
   }
   matches.push(mapping);
  }
  return matches.length===1?matches[0]:null;
 };
}
