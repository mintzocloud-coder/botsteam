/** Server-only SQL publication reader. Never cache across requests or accept HTTP registry input.
 * Publication bodies use camelCase IDs/versions; commerceContract emits policy snake_case.
 * Optional tenantEnablementLookup is a trusted adapter for deployments with enablement tables.
 * SQL failures propagate; absent, ambiguous, expired or invalid publications return no contract.
 */
import {releaseDigest} from './controls.mjs';
const kinds=new Set(['providers','models','mcp','tools','skills','templates']);
const text=value=>typeof value==='string'&&value.length>0&&value.length<=500;
const strings=value=>Array.isArray(value)&&value.every(text);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const version=value=>text(value)||Number.isSafeInteger(value)&&value>0;
const numericBounds=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length>0&&Object.entries(value).every(([key,v])=>/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)&&typeof v==='number'&&Number.isFinite(v));
export function createPublishedRegistryResolver({db,now=()=>new Date(),resolveAdapter=async()=>undefined,tenantEnablementLookup}){
 if(!db?.query)throw Error('Admin publication database required');
 async function verifiedRows({kind,organizationId}){
  if(!kinds.has(kind)||!text(organizationId))return [];
  const rows=(await db.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section=$1 AND state='published' ORDER BY id",[`registry:${kind}`])).rows;
  const accepted=[];
  for(const row of rows){const b=row.body;
   if(!b||!version(b.version)||!row.reviewer||row.reviewer===row.created_by||!Array.isArray(b.evidence)||!b.evidence.length)continue;
   if(b.tenantIds!==undefined&&(!strings(b.tenantIds)||!b.tenantIds.includes(organizationId)))continue;
   if(tenantEnablementLookup&&await tenantEnablementLookup({organizationId,kind,releaseId:row.id,version:String(b.version)})!==true)continue;
   let valid=true;
   for(const e of b.evidence){if(!text(e?.id)){valid=false;break;}const r=(await db.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];
    if(!r||r.passed!==true||r.kind!==kind||r.release_id!==row.id||r.release_digest!==releaseDigest(b)||!hash(r.proof_digest)||!text(r.verifier_id)||[row.created_by,row.reviewer].includes(r.verifier_id)||!Number.isFinite(new Date(r.expires_at).getTime())||new Date(r.expires_at).getTime()<=new Date(now()).getTime()){valid=false;break;}
   }
   if(valid)accepted.push(row);
  }
  return accepted;
 }
 async function list({kind,organizationId}){
  return (await verifiedRows({kind,organizationId})).map(({id,body:b})=>({id,version:String(b.version),published:true,...Object.fromEntries(['name','description','connectorId','toolId','scope','operation','schemaHash','policyReference','policyVersion','risk'].filter(k=>text(b[k])).map(k=>[k,b[k]])),...Object.fromEntries(['regions','capabilities'].filter(k=>strings(b[k])).map(k=>[k,[...b[k]]]))}));
 }
 async function integrationRegistry({organizationId}){
  const connectors=await list({kind:'mcp',organizationId});const tools=await list({kind:'tools',organizationId});const result=[];
  for(const c of connectors){if(!text(c.connectorId)||!strings(c.regions)||!c.regions.length||connectors.filter(x=>x.connectorId===c.connectorId).length!==1)continue;
   const adapter=await resolveAdapter({connectorId:c.connectorId,version:c.version,releaseId:c.id});
   result.push({id:c.connectorId,version:c.version,published:true,name:c.name||c.connectorId,description:c.description||'',regions:c.regions,capabilities:c.capabilities||[],...(adapter?{adapter}:{}),tools:tools.filter(t=>t.connectorId===c.connectorId&&text(t.toolId)&&text(t.scope)&&hash(t.schemaHash)&&text(t.policyReference)&&text(t.policyVersion)).map(t=>({id:t.toolId,version:t.version,scope:t.scope,published:true}))});
  }
  return result;
 }
 async function commerceContract({organizationId,toolId,connectorId,operation}){
  if(![toolId,connectorId,operation].every(text))return null;
  const tools=(await verifiedRows({kind:'tools',organizationId})).filter(r=>r.body.toolId===toolId&&r.body.connectorId===connectorId&&r.body.operation===operation);
  const connectors=(await verifiedRows({kind:'mcp',organizationId})).filter(r=>r.body.connectorId===connectorId);
  if(tools.length!==1||connectors.length!==1)return null;
  const {body:b,id}=tools[0];
  if(!hash(b.schemaHash)||!text(b.policyReference)||!text(b.policyVersion)||b.risk!=='marketplace-write'||b.intentSchemaVersion!==1||!numericBounds(b.bounds)||!Number.isSafeInteger(b.approvalTimeoutSeconds)||b.approvalTimeoutSeconds<1||b.approvalTimeoutSeconds>86400)return null;
  return {risk:b.risk,operation,policy_version:b.policyVersion,policy_reference:b.policyReference,intent_schema_version:b.intentSchemaVersion,tool_id:toolId,tool_version:String(b.version),tool_input_schema_hash:b.schemaHash,connector_version:String(connectors[0].body.version),registry_release_id:id,bounds:structuredClone(b.bounds),approval_timeout_seconds:b.approvalTimeoutSeconds};
 }
 return {list,integrationRegistry,commerceContract};
}
