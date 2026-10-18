import {proxyActivities,defineSignal,setHandler,condition} from '@temporalio/workflow';
import {validateResume} from './contracts.mjs';
const activities=proxyActivities({startToCloseTimeout:'2 minutes',retry:{maximumAttempts:1}});
export const approvalDecision=defineSignal('approvalDecision');
/** Workflow input/history must contain opaque references, never provider secrets or raw data. */
export async function governedTask(command){
 let decision;setHandler(approvalDecision,value=>{if(value&&Object.keys(value).sort().join(',')==='approvalRef,decisionRef'&&typeof value.approvalRef==='string'&&typeof value.decisionRef==='string'&&value.decisionRef)decision=value;});
 const plan=await activities.planBounded({commandRef:command.commandRef,organizationId:command.organizationId});
 if(plan.terminal)return {state:plan.state,taskRef:command.taskRef};
 if(plan.approvalRef){
 await activities.project({organizationId:command.organizationId,taskRef:command.taskRef,state:'waiting-approval'});
 if(!await condition(()=>decision?.approvalRef===plan.approvalRef,'24 hours'))return activities.closeTask({organizationId:command.organizationId,taskRef:command.taskRef,state:'failed',reason:'approval-timeout'});
 const persisted=await activities.resolveApprovalDecision({organizationId:command.organizationId,taskRef:command.taskRef,approvalRef:plan.approvalRef,decisionRef:decision.decisionRef});
 if(!persisted?.approved)return activities.closeTask({organizationId:command.organizationId,taskRef:command.taskRef,state:'failed',reason:'approval-denied'});
 try{validateResume(plan.approval,persisted,Date.now());}catch{return activities.closeTask({organizationId:command.organizationId,taskRef:command.taskRef,state:'failed',reason:'approval-invalid-reapproval-required'});}
 }
 const authority=await activities.recheckAuthority({organizationId:command.organizationId,taskRef:command.taskRef,approvalRef:plan.approvalRef});
 if(!authority.allowed)return activities.closeTask({organizationId:command.organizationId,taskRef:command.taskRef,state:'failed',reason:'authority-revoked'});
 const effect=await activities.dispatchJournaled({organizationId:command.organizationId,taskRef:command.taskRef,approvalRef:plan.approvalRef,intentRef:plan.intentRef});
 if(effect.state==='unknown-effect'){
 await activities.project({organizationId:command.organizationId,taskRef:command.taskRef,state:'unknown-effect'});
 return {state:'unknown-effect',taskRef:command.taskRef,reconciliationRequired:true};
 }
 const observation=await activities.verifyIndependent({organizationId:command.organizationId,taskRef:command.taskRef,receiptRef:effect.receiptRef});
 return activities.closeTask({organizationId:command.organizationId,taskRef:command.taskRef,state:observation.verified?'completed-verified':'waiting-provider',evidenceRefs:observation.evidenceRefs});
}
/** Read-only routines can emit findings but have no effect-dispatch activity path. */
export async function observeRoutine(command){
 if(command.mode!=='read-only')throw Error('read-only routine required');
 const observation=await activities.observeAuthorized({organizationId:command.organizationId,commandRef:command.commandRef,routineId:command.routineId});
 if(!observation.evidenceRefs?.length)return {status:'no-data'};
 return activities.recordSourceFindings({organizationId:command.organizationId,routineId:command.routineId,observationRef:observation.observationRef});
}

/** Only opaque references enter history; the activity owns current policy and typed output validation. */
export async function delegatedSkill({organizationId,delegationId,...extra}){if(Object.keys(extra).length||typeof organizationId!=='string'||typeof delegationId!=='string')throw Error('Tenant and delegation references required');return activities.executeDelegatedSkill({organizationId,delegationId});}
