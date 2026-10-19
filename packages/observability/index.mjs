import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {withTenant} from '../data/index.mjs';
export const observabilityMigration=readFileSync(new URL('./migration.sql',import.meta.url),'utf8');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fields=new Set(['kind','requestId','taskId','providerId','modelId','status','durationMs','inputTokens','outputTokens','costMinor','currency','estimated','evidenceRefs']);
const reject=code=>{throw Object.assign(Error(code),{code,status:code==='telemetry_read_denied'?403:400});};
function validate(o){
 if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!fields.has(k)))reject('invalid_telemetry_fields');
 if(!['span','cost'].includes(o.kind)||(typeof o.requestId!=='string'||!uuid.test(o.requestId))||o.taskId!==undefined&&(typeof o.taskId!=='string'||!uuid.test(o.taskId))||!['ok','error','cancelled','blocked'].includes(o.status)||typeof o.estimated!=='boolean')reject('invalid_telemetry_observation');
 for(const key of ['providerId','modelId'])if(o[key]!==undefined&&(typeof o[key]!=='string'||! /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/.test(o[key])))reject('invalid_telemetry_identifier');
 for(const [key,max] of [['durationMs',86400000],['inputTokens',1e9],['outputTokens',1e9],['costMinor',1e12]])if(o[key]!==undefined&&(!Number.isSafeInteger(o[key])||o[key]<0||o[key]>max))reject('invalid_telemetry_measurement');
 if((o.costMinor===undefined)!==(o.currency===undefined)||o.currency!==undefined&&!['USD','INR'].includes(o.currency)||o.kind==='cost'&&o.costMinor===undefined)reject('invalid_telemetry_cost');
 if(o.evidenceRefs!==undefined&&(!Array.isArray(o.evidenceRefs)||o.evidenceRefs.length>20||o.evidenceRefs.some(r=>typeof r!=='string'||!uuid.test(r))))reject('invalid_telemetry_evidence');
}
/** Trusted server producers only. Do not expose this writer through a customer HTTP body. */
export async function appendTelemetryObservation(db,{organizationId,actorId=null,observation}){
 validate(observation);if(actorId!==null&&(typeof actorId!=='string'||!uuid.test(actorId)))reject('invalid_telemetry_actor');const o=observation,id=randomUUID();
 await withTenant(db,organizationId,c=>c.query('INSERT INTO botsteam.telemetry_observations(id,organization_id,actor_id,kind,request_id,task_id,provider_id,model_id,status,duration_ms,input_tokens,output_tokens,cost_minor,currency,estimated,evidence_refs) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',[id,organizationId,actorId,o.kind,o.requestId,o.taskId??null,o.providerId??null,o.modelId??null,o.status,o.durationMs??null,o.inputTokens??null,o.outputTokens??null,o.costMinor??null,o.currency??null,o.estimated,JSON.stringify(o.evidenceRefs??[])]));return {id};
}
function bounds({from,to,limit=100},clock){const value=clock(),now=value instanceof Date?value.getTime():value,end=to===undefined?now:Date.parse(to),start=from===undefined?end-86400000:Date.parse(from);if(!Number.isFinite(now)||!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>now||end-start>31*86400000||!Number.isSafeInteger(limit)||limit<1||limit>100)reject('invalid_telemetry_query');return [new Date(start).toISOString(),new Date(end).toISOString(),limit];}
const aggregate=async(c,organizationId,b)=>({from:b[0],to:b[1],groups:(await c.query(`SELECT kind,provider_id,model_id,status,currency,estimated,count(*)::int AS observations,
 sum(duration_ms)::text AS duration_ms,sum(input_tokens)::text AS input_tokens,sum(output_tokens)::text AS output_tokens,sum(cost_minor)::text AS cost_minor
 FROM botsteam.telemetry_observations WHERE organization_id=$1 AND created_at>=$2 AND created_at<$3
 GROUP BY kind,provider_id,model_id,status,currency,estimated ORDER BY kind,provider_id,model_id,status,currency,estimated LIMIT $4`,[organizationId,...b])).rows});
/** Membership is re-read for every aggregate query. Monetary totals remain separated by currency and estimate status. */
export async function queryTelemetryAggregates(db,{organizationId,userId,from,to,limit,clock=()=>new Date()}){
 if(!uuid.test(userId??''))reject('telemetry_read_denied');const b=bounds({from,to,limit},clock);
 return withTenant(db,organizationId,async c=>{const m=await c.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[organizationId,userId]);if(!m.rows.length)reject('telemetry_read_denied');return aggregate(c,organizationId,b);});
}
/** Only an explicit server-injected permission adapter can authorize cross-tenant operator access. */
export function createPrivilegedTelemetryReader({db,authorizeCurrentPermission,clock=()=>new Date()}){
 if(typeof authorizeCurrentPermission!=='function')throw Error('Current telemetry permission adapter required');
 return async({principal,organizationId,from,to,limit})=>{if(await authorizeCurrentPermission({principal,organizationId,permission:'ops.telemetry.read'})!==true)reject('telemetry_read_denied');const b=bounds({from,to,limit},clock);return withTenant(db,organizationId,c=>aggregate(c,organizationId,b));};
}

const instrumentationFields=new Set(['organizationId','actorId','requestId','taskId','providerId','modelId','evidenceRefs']);
/** Server-owned metadata only. Operation inputs, results and exception contents never enter telemetry. */
export function createTelemetryInstrumentation({db,write=appendTelemetryObservation,monotonicNow=()=>performance.now(),onTelemetryFailure=()=>{}}){
 if(typeof write!=='function'||typeof monotonicNow!=='function'||typeof onTelemetryFailure!=='function')throw Error('Invalid telemetry adapter');
 return async function instrument(metadata,operation){
  if(!metadata||typeof metadata!=='object'||Array.isArray(metadata)||Reflect.ownKeys(metadata).some(k=>!instrumentationFields.has(k)))reject('invalid_telemetry_fields');
  // Copy the allowlist before executing user work, including a detached evidence array.
  const {organizationId,actorId=null,requestId,taskId,providerId,modelId}=metadata;
  if(typeof organizationId!=='string'||!uuid.test(organizationId))reject('invalid_telemetry_organization');
  if(actorId!==null&&(typeof actorId!=='string'||!uuid.test(actorId)))reject('invalid_telemetry_actor');
  const observation={kind:'span',requestId,taskId,providerId,modelId,status:'ok',estimated:false,evidenceRefs:metadata.evidenceRefs===undefined?[]:Array.isArray(metadata.evidenceRefs)?[...metadata.evidenceRefs]:metadata.evidenceRefs};
  validate(observation);
  if(typeof operation!=='function')reject('invalid_telemetry_operation');
  const failure=async()=>{try{await onTelemetryFailure('telemetry_write_failed');}catch{ /* Diagnostics must never replace the operation outcome. */ }};
  let started;
  try{started=monotonicNow();}catch{ /* A failed timer is handled like a failed writer. */ }
  let result,error,failed=false;
  try{result=await operation();}catch(e){failed=true;error=e;}
  try{
   const ended=monotonicNow(),durationMs=Math.round(ended-started);
   if(!Number.isFinite(started)||!Number.isFinite(ended)||ended<started||!Number.isSafeInteger(durationMs)||durationMs>86400000)throw Error('Invalid telemetry timer');
   await write(db,{organizationId,actorId,observation:{...observation,status:failed?'error':'ok',durationMs}});
  }catch{await failure();}
  if(failed)throw error;
  return result;
 };
}
