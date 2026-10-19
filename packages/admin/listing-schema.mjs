import {releaseDigest} from './controls.mjs';
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=500;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
/** Server composition hook for createCommerceHandler.resolveListingSchema.
 * Existing registry:templates publication body:
 * {purpose:'marketplace-listing-schema', version, tenantIds, providerId,
 *  marketplace, category, schema, evidence:[{id}]}.
 * Each request reads current publication and independent immutable SQL evidence.
 * Missing, ambiguous, revoked, expired or mismatched releases yield null (held).
 * SQL failures propagate; request schema/evidence never supplies authority.
 */
export function createListingSchemaResolver({adminDb,now=()=>new Date()}){
 if(!adminDb?.query)throw Error('Admin publication database required');
 return async function resolveListingSchema({principal,target}){
  if(!text(principal?.tenant_id)||principal.tenant_id!==target?.org||!['provider','marketplace','category'].every(key=>text(target[key])))return null;
  const rows=(await adminDb.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section='registry:templates' AND state='published' ORDER BY id")).rows;
  const matches=[];const current=new Date(now()).getTime();if(!Number.isFinite(current))return null;
  for(const row of rows){const b=row.body;
   if(!object(b)||b.purpose!=='marketplace-listing-schema'||!text(b.version)||!text(row.created_by)||!text(row.reviewer)||row.reviewer===row.created_by||!Array.isArray(b.tenantIds)||!b.tenantIds.length||!b.tenantIds.every(text)||!b.tenantIds.includes(principal.tenant_id)||b.providerId!==target.provider||b.marketplace!==target.marketplace||b.category!==target.category||!object(b.schema)||!Array.isArray(b.evidence)||!b.evidence.length)continue;
   const definitions=b.schema.properties??b.schema.fields,required=b.schema.required??b.schema.required_fields;
   if(!object(definitions)||!Array.isArray(required)||!required.every(name=>text(name)&&Object.hasOwn(definitions,name)))continue;
   let valid=true;
   for(const e of b.evidence){
    if(!text(e?.id)){valid=false;break;}
    const proof=(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];
    const expires=new Date(proof?.expires_at).getTime(),created=new Date(proof?.created_at).getTime();
    if(!proof||proof.passed!==true||proof.kind!=='templates'||proof.release_id!==row.id||proof.release_digest!==releaseDigest(b)||!hash(proof.proof_digest)||!text(proof.verifier_id)||[row.created_by,row.reviewer].includes(proof.verifier_id)||!Number.isFinite(expires)||expires<=current||!Number.isFinite(created)||created>current){valid=false;break;}
   }
   if(valid)matches.push({...structuredClone(b.schema),revision:JSON.stringify([row.id,b.version,releaseDigest(b)])});
  }
  return matches.length===1?matches[0]:null;
 };
}
