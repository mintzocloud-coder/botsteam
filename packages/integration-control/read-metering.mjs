import {readFileSync} from 'node:fs';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
export const mcpReadMeteringMigration=readFileSync(new URL('./005_read_metering.sql',import.meta.url),'utf8');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const identifier=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/.test(x);
const fail=code=>{throw Object.assign(Error(code),{code,status:code==='mcp_read_quota_exhausted'?429:403});};
function fields(value,allowed){if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).some(k=>!allowed.includes(k)))fail('invalid_mcp_metering_fields');}
/** Trusted server adapter. resolvePolicy runs under the tenant organization lock, using this transaction.
 * It must recheck hosted MCP/tool rights and return {active:true,hostedMcp:true,version,windowSeconds,maxCalls}.
 * Reserve commits before provider invocation. Never invoke provider on a reused reservation.
 * Every reservation remains counted, including crashes, timeouts and failed provider calls.
 */
export function createMcpReadMetering({db,resolvePolicy,clock=()=>new Date()}){
 if(typeof resolvePolicy!=='function'||typeof clock!=='function')throw Error('Current MCP policy adapter required');
 const database=transactionalDatabase(db);
 const scoped=(organizationId,fn)=>database.transaction(async client=>{await client.query("SELECT set_config('app.organization_id',$1,true)",[organizationId]);return fn(client);});
 const timestamp=()=>{const time=clock();if(!(time instanceof Date)||!Number.isFinite(time.getTime()))fail('invalid_mcp_metering_clock');return time;};
 async function reserve(metadata){
  fields(metadata,['organizationId','userId','slotId','toolId','toolVersion','invocationId']);
  const {organizationId,userId,slotId,toolId,toolVersion,invocationId}=metadata;
  if(!uuid(organizationId)||!uuid(userId)||!uuid(slotId)||!uuid(invocationId)||!identifier(toolId)||!identifier(toolVersion))fail('invalid_mcp_metering_metadata');
  return scoped(organizationId,async client=>{
   if(!(await client.query('SELECT id FROM botsteam.organizations WHERE id=$1 AND organization_id=$1 FOR UPDATE',[organizationId])).rows.length)fail('mcp_organization_denied');
   if(!(await client.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[organizationId,userId])).rows.length)fail('mcp_membership_denied');
   if(!(await client.query('SELECT id FROM botsteam.slots WHERE organization_id=$1 AND id=$2 AND assigned=true FOR SHARE',[organizationId,slotId])).rows.length)fail('mcp_slot_denied');
   const policy=await resolvePolicy({client,organizationId,userId,slotId,toolId,toolVersion});
   if(policy?.active!==true||policy.hostedMcp!==true||!identifier(policy.version)||!Number.isSafeInteger(policy.windowSeconds)||policy.windowSeconds<1||policy.windowSeconds>2678400||!Number.isSafeInteger(policy.maxCalls)||policy.maxCalls<0||policy.maxCalls>1000000000)fail('mcp_read_policy_denied');
   const now=timestamp(),windowStart=new Date(Math.floor(now.getTime()/(policy.windowSeconds*1000))*policy.windowSeconds*1000).toISOString();
   // Counts remain shared across tools, actors and policy versions within the current rolling organization window.
   const count=(await client.query('SELECT count(*)::int AS calls FROM botsteam.mcp_read_invocations WHERE organization_id=$1 AND reserved_at>$2',[organizationId,new Date(now.getTime()-policy.windowSeconds*1000).toISOString()])).rows[0].calls;
   if(count>=policy.maxCalls)fail('mcp_read_quota_exhausted');
   await client.query('INSERT INTO botsteam.mcp_read_windows(organization_id,window_start,window_seconds,reserved_calls) VALUES($1,$2,$3,1) ON CONFLICT(organization_id,window_start,window_seconds) DO UPDATE SET reserved_calls=botsteam.mcp_read_windows.reserved_calls+1',[organizationId,windowStart,policy.windowSeconds]);
   await client.query('INSERT INTO botsteam.mcp_read_invocations(id,organization_id,actor_id,slot_id,tool_id,tool_version,policy_version,window_start,window_seconds,reserved_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[invocationId,organizationId,userId,slotId,toolId,toolVersion,policy.version,windowStart,policy.windowSeconds,now.toISOString()]);
   return {organizationId,invocationId,allowed:true,policyVersion:policy.version,windowStart,windowSeconds:policy.windowSeconds};
  });
 }
 async function finish(metadata){
  fields(metadata,['organizationId','userId','invocationId','status','durationMs']);
  const {organizationId,userId,invocationId,status,durationMs}=metadata;
  if(!uuid(organizationId)||!uuid(userId)||!uuid(invocationId)||!['observed','failed','timeout','cancelled'].includes(status)||durationMs!==undefined&&(!Number.isSafeInteger(durationMs)||durationMs<0||durationMs>86400000))fail('invalid_mcp_metering_outcome');
  return scoped(organizationId,async client=>{
   if(!(await client.query('SELECT id FROM botsteam.mcp_read_invocations WHERE organization_id=$1 AND actor_id=$2 AND id=$3',[organizationId,userId,invocationId])).rows.length)fail('mcp_invocation_denied');
   const result=await client.query('INSERT INTO botsteam.mcp_read_outcomes(invocation_id,organization_id,status,duration_ms,finished_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(invocation_id) DO NOTHING RETURNING invocation_id',[invocationId,organizationId,status,durationMs??null,timestamp().toISOString()]);
   return {recorded:result.rows.length===1};
  });
 }
 return {reserve,finish};
}
