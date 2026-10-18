import {releaseDigest} from './controls.mjs';
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=10000;
const strings=v=>Array.isArray(v)&&v.every(text)&&new Set(v).size===v.length;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const policyValid=b=>b&&positive(b.budgetLimit)&&Number.isSafeInteger(b.capacityLimit)&&b.capacityLimit>=0&&strings(b.allowedTools)&&positive(b.maxDurationMs);
/** Fail-closed server adapters. Admin DB is a separate privileged publication connection. */
export function createWorkforceResolvers({adminDb,now=()=>Date.now()}){
 if(typeof adminDb?.query!=='function')throw Error('Admin database required');
 async function authority(p,tx){
  if(!p?.product_rights?.includes('ai-staff')||!tx?.query)return false;
  const row=(await tx.query("SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE",[p.organization_id,p.user_id])).rows[0];return ['owner','admin'].includes(row?.role);
 }
 async function resolvePolicy(p,tx){
  if(!await authority(p,tx))return null;
  const rows=(await adminDb.query("SELECT body FROM botsteam_admin.resources WHERE section='staff' AND state='active' AND body->>'organizationId'=$1",[p.organization_id])).rows;
  if(rows.length!==1||!policyValid(rows[0].body))return null;const b=rows[0].body;
  return {canGovernStaff:true,capacityLimit:b.capacityLimit,budgetLimit:b.budgetLimit,allowedTools:[...b.allowedTools],maxDurationMs:b.maxDurationMs};
 }
 async function resolveRegistry(p,tx){
  if(!await authority(p,tx))return [];
  const rows=(await adminDb.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section='registry:templates' AND state='published' ORDER BY id")).rows;
  const result=[];
  for(const row of rows){const b=row.body;
   if(!b||!text(row.id)||!text(b.version)||!strings(b.tools)||!positive(b.budget)||!text(b.outputSchema)||!row.reviewer||row.reviewer===row.created_by||!Array.isArray(b.evidence)||!b.evidence.length)continue;
   if(b.tenantIds!==undefined&&(!strings(b.tenantIds)||!b.tenantIds.includes(p.organization_id)))continue;
   let verified=true;
   for(const e of b.evidence){if(!text(e?.id)){verified=false;break;}
    const proof=(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];
    if(!proof||proof.kind!=='templates'||proof.release_id!==row.id||proof.passed!==true||proof.release_digest!==releaseDigest(b)||!hash(proof.proof_digest)||!text(proof.verifier_id)||[row.created_by,row.reviewer].includes(proof.verifier_id)||!Number.isFinite(Date.parse(proof.expires_at))||Date.parse(proof.expires_at)<=now()){verified=false;break;}
   }
   if(verified)result.push({id:row.id,version:b.version,published:true,tools:[...b.tools],budget:b.budget,outputSchema:b.outputSchema,...(text(b.name)?{name:b.name}:{}),...(text(b.description)?{description:b.description}:{})});
  }
  return result.filter(t=>result.filter(x=>x.id===t.id&&x.version===t.version).length===1);
 }
 async function validateContract(c,{principal:p,task,staff,template,policy,tx}={}){
  if(!await authority(p,tx)||!policyValid(policy)||!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['objective','templateVersion','outputSchema','tools','evidenceRefs','budget','deadline'].includes(k)))return false;
  if(!text(c.objective)||!strings(c.tools)||!strings(c.evidenceRefs)||!c.evidenceRefs.length||!positive(c.budget)||!Number.isSafeInteger(c.deadline)||c.deadline<=now()||c.deadline-now()>policy.maxDurationMs)return false;
  if(!task?.id||staff?.organization_id!==p.organization_id||staff?.actor_id!==p.user_id||staff.state!=='active'||template?.published!==true||c.templateVersion!==template.version||c.outputSchema!==template.outputSchema||!text(c.outputSchema)||c.budget>Math.min(policy.budgetLimit,staff.budget,template.budget)||c.tools.some(t=>!policy.allowedTools.includes(t)||!staff.tools.includes(t)||!template.tools.includes(t)))return false;
  // Re-read authoritative persisted grants; posted task/evidence objects are never proof.
  const persisted=(await tx.query('SELECT evidence_refs,state FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR SHARE',[p.organization_id,p.user_id,task.id])).rows[0];
  return !!persisted&&!['completed-verified','failed','cancelled'].includes(persisted.state)&&strings(persisted.evidence_refs)&&c.evidenceRefs.every(ref=>persisted.evidence_refs.includes(ref));
 }
 return {resolvePolicy,resolveRegistry,validateContract};
}
