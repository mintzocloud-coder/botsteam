import {createHash} from 'node:crypto';
import {WorkflowExecutionAlreadyStartedError} from '@temporalio/client';
import {transactionalDatabase} from '../api/transaction.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function references(input){if(!input||Object.keys(input).sort().join(',')!=='delegationId,organizationId'||!uuid.test(input.organizationId)||!uuid.test(input.delegationId))throw Error('Tenant and delegation references required');return {organizationId:input.organizationId.toLowerCase(),delegationId:input.delegationId.toLowerCase()};}
export const delegationWorkflowId=(organizationId,delegationId)=>'bt-delegation-'+createHash('sha256').update(JSON.stringify([organizationId.toLowerCase(),delegationId.toLowerCase()])).digest('hex');
/** Duplicate acceptance is restricted to the official SDK error for this exact ID. */
export async function startDelegatedSkill(client,input,{taskQueue='botsteam-governed'}={}){
 const ref=references(input),workflowId=delegationWorkflowId(ref.organizationId,ref.delegationId);
 if(typeof taskQueue!=='string'||!taskQueue.trim())throw Error('Task queue required');
 let duplicate=false;
 try{await client.workflow.start('delegatedSkill',{workflowId,taskQueue,workflowIdReusePolicy:'REJECT_DUPLICATE',workflowIdConflictPolicy:'FAIL',args:[ref]});}
 catch(error){if(!(error instanceof WorkflowExecutionAlreadyStartedError)||error.workflowId!==workflowId)throw error;duplicate=true;}
 return {accepted:true,duplicate,workflowId,...ref};
}
/** Internal tenant-scoped scheduling relay. No transaction spans Temporal I/O.
 * Crash/replay starts the same workflow ID; ACK means scheduled, never skill success.
 */
export function createDelegationDispatch({db,client,start,assertRuntimeAllowed,taskQueue}){
 const database=transactionalDatabase(db),send=start??(client?(ref=>startDelegatedSkill(client,ref,{taskQueue})):undefined);
 if(typeof send!=='function'||typeof assertRuntimeAllowed!=='function')throw Error('Scheduling adapter and runtime containment gate required');
 const scope=(org,work)=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);return work(tx);});
 return async function dispatch(principal,{limit=20}={}){
  if(!uuid.test(principal?.organization_id)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid delegation dispatch scope/limit');
  const organizationId=principal.organization_id.toLowerCase();
  const rows=await scope(organizationId,async tx=>(await tx.query('SELECT o.organization_id,o.delegation_id FROM bt_workforce_dispatch_outbox o JOIN bt_workforce_delegations d ON d.organization_id=o.organization_id AND d.id=o.delegation_id WHERE o.organization_id=$1 AND o.published_at IS NULL ORDER BY o.created_at,o.delegation_id LIMIT $2',[organizationId,limit])).rows);
  let accepted=0;
  for(const row of rows){
   if(row.organization_id!==organizationId)throw Error('Delegation outbox scope mismatch');
   const ref=references({organizationId,delegationId:row.delegation_id});
   const allowed=await assertRuntimeAllowed({organizationId,jobId:ref.delegationId});
   if(allowed===false||allowed?.allowed===false)throw Error('Runtime contained');
   const receipt=await send(ref);
   if(receipt?.accepted!==true||receipt.organizationId!==organizationId||receipt.delegationId!==ref.delegationId||receipt.workflowId!==delegationWorkflowId(organizationId,ref.delegationId)||typeof receipt.duplicate!=='boolean')throw Error('Invalid delegation scheduling receipt');
   await scope(organizationId,async tx=>{const ack=await tx.query('UPDATE bt_workforce_dispatch_outbox SET published_at=COALESCE(published_at,now()) WHERE organization_id=$1 AND delegation_id=$2 RETURNING delegation_id',[organizationId,ref.delegationId]);if(ack.rows.length!==1)throw Error('Delegation acknowledgement conflict');});
   accepted++;
  }
  return {accepted};
 };
}
