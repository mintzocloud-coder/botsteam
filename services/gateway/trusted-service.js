import { randomUUID } from 'node:crypto';
import { Gateway } from './index.js';
import { PostgresExecutionJournal } from './postgres-journal.js';
import { consumeApprovalInTransaction,validateApprovalInTransaction } from '../../packages/data/index.mjs';
/** Server-only composition. evaluateCurrentAuthority must load scoped current policy,
 * provider consent, grant, source freshness and caps using this transaction connection.
 * No client-provided allow flags or approver identities are accepted as authority. */
export function createTrustedGateway({pool,registry,evaluateCurrentAuthority,observeEffect,clock=()=>new Date(),leaseMs}){
 if(typeof evaluateCurrentAuthority!=='function')throw Error('current authority evaluator required');
 const authorizeEffect=async({client,organizationId,actorId,snapshot,reconciliation=false})=>{
  const tool=registry.get(snapshot.tool_id,snapshot.tool_version);
  if(!tool?.published||tool.risk!=='write'||tool.operation!==snapshot.operation||tool.connectorVersion!==snapshot.connector_version||tool.schemaVersion!==snapshot.tool_input_schema_hash)return false;
  const member=await client.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[organizationId,actorId]);
  if(!member.rows.some(r=>['owner','admin','member'].includes(r.role)))return false;
  const policy=await evaluateCurrentAuthority({client,organizationId,actorId,snapshot,reconciliation});
  return policy?.decision==='allow'&&policy.policyVersion===snapshot.policy_version;
 };
 const authorizeApproval=async({client,organizationId,actorId,snapshot,digest,logicalEffectKey,approvalId,retry})=>{
  if(!approvalId)return false;
  const tool=registry.get(snapshot.tool_id,snapshot.tool_version);
  const args={organizationId,approvalId,consumptionId:randomUUID(),actorId,digest,operation:snapshot.operation,policyVersion:snapshot.policy_version,toolVersion:snapshot.tool_version,connectorVersion:snapshot.connector_version,schemaHash:snapshot.tool_input_schema_hash,toolPublished:tool?.published===true,authorizeEffect,now:clock()};
  if(retry){
   await validateApprovalInTransaction(client,args);
   // Exact immutable binding was locked/checked by journal before this callback.
   const prior=await client.query('SELECT id FROM botsteam.approval_consumptions WHERE organization_id=$1 AND approval_id=$2',[organizationId,approvalId]);if(prior.rows.length!==1)return false;
  }else await consumeApprovalInTransaction(client,args);
  return true;
 };
 const durableJournal=new PostgresExecutionJournal({pool,authorizeEffect,authorizeApproval,observeEffect,clock,leaseMs});
 return {gateway:new Gateway({registry,durableJournal,clock:()=>clock().getTime()}),journal:durableJournal};
}
