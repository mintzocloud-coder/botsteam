import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
export const qualityEvaluationsMigration=readFileSync(new URL('./quality-evaluations.sql',import.meta.url),'utf8');
const kinds=new Set(['provider','model','template','tool']);
const moduleCounts={A:9,B:11,C:16,D:16,E:10,F:8,G:8,H:12,I:6};
const moduleId=v=>typeof v==='string'&&/^[A-I][0-9]{2}$/.test(v)&&Number(v.slice(1))>=1&&Number(v.slice(1))<=moduleCounts[v[0]];
const levels=new Set(['fixture-passed','sandbox-passed','authorized-production-passed']);
const ref=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,159}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const list=(v,max,predicate)=>Array.isArray(v)&&v.length<=max&&v.every(predicate)&&new Set(v).size===v.length;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const digest=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function target(value){
 if(!exact(value,['kind','id','version','releaseId','releaseDigest'])||!kinds.has(value.kind)||!ref(value.id)||!ref(value.version)||!ref(value.releaseId)||!hash(value.releaseDigest))fail(422,'EVALUATION_TARGET_REQUIRED');
 return {kind:value.kind,id:value.id,version:value.version,releaseId:value.releaseId,releaseDigest:value.releaseDigest};
}
function payload(value,now,maxCases){
 if(!exact(value,['requestId','target','mode','environment','evidenceLevel','specRevision','provenanceId','proofDigest','cases','evidenceRefs','moduleIds','scenarioIds','observedAt','expiresAt'])||!uuid(value.requestId)||!['offline','online'].includes(value.mode)||!ref(value.environment)||!levels.has(value.evidenceLevel)||value.specRevision!=='1.1.1'||!ref(value.provenanceId)||!hash(value.proofDigest))fail(422,'INVALID_EVALUATION');
 const t=target(value.target),cases=value.cases;
 if(!Array.isArray(cases)||!cases.length||cases.length>maxCases||cases.some(c=>!exact(c,['id','qualityScoreBps','safetyPassed'])||!ref(c.id)||!Number.isSafeInteger(c.qualityScoreBps)||c.qualityScoreBps<0||c.qualityScoreBps>10000||typeof c.safetyPassed!=='boolean')||new Set(cases.map(c=>c.id)).size!==cases.length)fail(422,'INVALID_EVALUATION_CASES');
 if(!list(value.evidenceRefs,20,ref)||!value.evidenceRefs.length||!list(value.moduleIds,96,moduleId)||!value.moduleIds.includes('C14')||!list(value.scenarioIds,60,v=>typeof v==='string'&&/^T(?:0[1-9]|[1-5][0-9]|60)$/.test(v)))fail(422,'INVALID_EVALUATION_LINEAGE');
 const observed=Date.parse(value.observedAt),expires=Date.parse(value.expiresAt);
 if(!Number.isFinite(observed)||!Number.isFinite(expires)||observed>now.getTime()||expires<=now.getTime()||expires<=observed||expires-observed>30*86400000)fail(422,'INVALID_EVALUATION_WINDOW');
 return {...value,target:t,cases:cases.map(c=>({...c})),observedAt:new Date(observed).toISOString(),expiresAt:new Date(expires).toISOString()};
}
/** Trusted server API only: never mount record/run as customer/admin JSON writes.
 * assertCurrentTarget checks current exact publication/policy versions before and after
 * bounded evaluation. Results do not publish routes, mutate skills or grant authority.
 * Trusted verifier explicitly authorizes evidence levels; fixture success cannot become live proof.
 */
export function createQualityEvaluations({db,authenticateVerifier,assertCurrentTarget,resolveAdminPrincipal,clock=()=>new Date(),qualityThresholdBps=8000,maxCases=20}){
 if(!db?.query||typeof authenticateVerifier!=='function'||typeof assertCurrentTarget!=='function'||!Number.isSafeInteger(maxCases)||maxCases<1||maxCases>100||!Number.isSafeInteger(qualityThresholdBps)||qualityThresholdBps<0||qualityThresholdBps>10000)throw Error('Trusted evaluation dependencies required');
 const database=transactionalDatabase(db);
 const verifier=async credential=>{const v=await authenticateVerifier(credential);if(!ref(v?.id)||v.trusted!==true||!Array.isArray(v.evidenceLevels))fail(403,'TRUSTED_EVALUATOR_REQUIRED');return v;};
 const current=async(t,v)=>{if(await assertCurrentTarget({target:t,verifierId:v.id})!==true)fail(409,'EVALUATION_TARGET_STALE');};
 async function persist(v,value){
  const data=payload(value,clock(),maxCases);if(!v.evidenceLevels.includes(data.evidenceLevel))fail(403,'EVALUATION_LEVEL_DENIED');await current(data.target,v);
  const score=Math.floor(data.cases.reduce((sum,c)=>sum+c.qualityScoreBps,0)/data.cases.length),safety=data.cases.every(c=>c.safetyPassed),verdict=safety&&score>=qualityThresholdBps?'passed':'failed',bodyHash=digest({...data,qualityThresholdBps});
  return database.transaction(async tx=>{
   const id=randomUUID();await tx.query('INSERT INTO botsteam_admin.ai_quality_evaluations(id,request_id,verifier_id,target_kind,target_id,target_version,release_id,release_digest,mode,environment,evidence_level,spec_revision,provenance_id,proof_digest,cases,evidence_refs,module_ids,scenario_ids,quality_score_bps,safety_passed,verdict,payload_digest,observed_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) ON CONFLICT(verifier_id,request_id) DO NOTHING',[id,data.requestId,v.id,data.target.kind,data.target.id,data.target.version,data.target.releaseId,data.target.releaseDigest,data.mode,data.environment,verdict==='passed'?data.evidenceLevel:'failed',data.specRevision,data.provenanceId,data.proofDigest,JSON.stringify(data.cases),JSON.stringify(data.evidenceRefs),JSON.stringify(data.moduleIds),JSON.stringify(data.scenarioIds),score,safety,verdict,bodyHash,data.observedAt,data.expiresAt]);
   const row=(await tx.query('SELECT * FROM botsteam_admin.ai_quality_evaluations WHERE verifier_id=$1 AND request_id=$2',[v.id,data.requestId])).rows[0];
   if(row.payload_digest!==bodyHash)fail(409,'EVALUATION_REQUEST_CONFLICT');
   return row;
  });
 }
 return {
  async record({verifierCredential,evaluation}){return persist(await verifier(verifierCredential),evaluation);},
  async run({verifierCredential,evaluation,cases,evaluateCase,signal}){
   const v=await verifier(verifierCredential),t=target(evaluation?.target);
   if(!levels.has(evaluation?.evidenceLevel)||!v.evidenceLevels.includes(evaluation.evidenceLevel))fail(403,'EVALUATION_LEVEL_DENIED');
   if(typeof evaluateCase!=='function'||!Array.isArray(cases)||!cases.length||cases.length>maxCases||cases.some(c=>!exact(c,['id','input'])||!ref(c.id))||new Set(cases.map(c=>c.id)).size!==cases.length)fail(422,'BOUNDED_EVALUATION_CASES_REQUIRED');
   payload({...evaluation,cases:cases.map(c=>({id:c.id,qualityScoreBps:0,safetyPassed:false}))},clock(),maxCases);
   await current(t,v);const results=[];
   for(const c of cases){signal?.throwIfAborted();await current(t,v);const output=await evaluateCase({id:c.id,input:c.input,target:t,signal});signal?.throwIfAborted();if(!exact(output,['qualityScoreBps','safetyPassed']))fail(422,'INVALID_EVALUATION_RESULT');results.push({id:c.id,...output});}
   await current(t,v);return persist(v,{...evaluation,cases:results});
  },
  async read(request){
   try{
    if(request.method!=='GET')fail(405,'METHOD_NOT_ALLOWED');const url=new URL(request.url);
    if(url.pathname!=='/api/v1/admin/staff/evaluations')fail(404,'NOT_FOUND');
    if(typeof resolveAdminPrincipal!=='function')fail(503,'ADMIN_EVALUATION_READER_UNAVAILABLE');
    const admin=await resolveAdminPrincipal(request);if(!admin?.userId||admin.audience!=='botsteam-super-admin')fail(401,'SEPARATE_ADMIN_REQUIRED');
    for(const k of url.searchParams.keys())if(!['kind','targetId'].includes(k)||url.searchParams.getAll(k).length!==1)fail(422,'INVALID_EVALUATION_FILTER');
    const kind=url.searchParams.get('kind'),id=url.searchParams.get('targetId');if(kind&&!kinds.has(kind)||id&&!ref(id))fail(422,'INVALID_EVALUATION_FILTER');
    const rows=await database.transaction(async tx=>{
     const grant=(await tx.query("SELECT permissions FROM botsteam_admin.grants WHERE user_id=$1 AND audience='botsteam-super-admin' AND active=true FOR SHARE",[admin.userId])).rows[0];
     if(!Array.isArray(grant?.permissions)||!['*','registries:evaluations:read'].some(p=>grant.permissions.includes(p)))fail(403,'EVALUATION_READ_DENIED');
     return (await tx.query('SELECT * FROM botsteam_admin.ai_quality_evaluations WHERE ($1::text IS NULL OR target_kind=$1) AND ($2::text IS NULL OR target_id=$2) ORDER BY observed_at DESC,id DESC LIMIT 100',[kind,id])).rows;
    });
    const items=[];for(const row of rows){const t={kind:row.target_kind,id:row.target_id,version:row.target_version,releaseId:row.release_id,releaseDigest:row.release_digest};items.push({...row,current:Date.parse(row.expires_at)>clock().getTime()&&await assertCurrentTarget({target:t,adminId:admin.userId})===true});}
    return Response.json({items,observed_at:clock().toISOString(),policyChangesEnabled:false},{headers:{'cache-control':'no-store'}});
   }catch(e){return Response.json({error:{code:e.code??'EVALUATION_READ_UNAVAILABLE'}},{status:e.status??503,headers:{'cache-control':'no-store'}});}
  }
 };
}

/** Isolated admin read surface; missing current-target proof labels records historical. */
export function createQualityEvaluationHandler({db,resolveAdminPrincipal,assertCurrentTarget=async()=>false,clock}){
 return createQualityEvaluations({db,resolveAdminPrincipal,assertCurrentTarget,clock,authenticateVerifier:async()=>null}).read;
}
