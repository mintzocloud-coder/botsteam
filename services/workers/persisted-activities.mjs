import {randomUUID} from 'node:crypto';
import {retrieveCurrentMemory} from '../../packages/ai/workspace.mjs';
import {transactionalDatabase} from '../api/transaction.mjs';
/** All authority and connector decisions come from server composition; no request or model grants. */
export function createPersistedActivities({db,taskRepository,resolveAuthority,analyze,planIntent,dispatchJournaled,verifyIndependent,observeAuthorized,recordSourceFindings,assertRuntimeAllowed,resolveApprovalDecision}){
 const database=transactionalDatabase(db);
 const scope=async ref=>{if(!ref.organizationId||!ref.taskRef)throw Error('Tenant/task reference required');const p={organization_id:ref.organizationId};const task=await taskRepository.get(p,ref.taskRef);if(!task)throw Error('Task unavailable');return {p:{...p,user_id:task.actor_id},task};};
 const recheck=async ref=>{const {task}=await scope(ref);if(typeof assertRuntimeAllowed!=='function')throw Error('Runtime authority gate unavailable');await assertRuntimeAllowed({organizationId:ref.organizationId,jobId:ref.taskRef});return resolveAuthority({organizationId:ref.organizationId,taskRef:ref.taskRef,actorId:task.actor_id,...(ref.approvalRef?{approvalRef:ref.approvalRef}:{})});};
 const project=async ref=>{const {p,task}=await scope(ref);if(task.state===ref.state)return task;return taskRepository.project(p,task.id,task.revision,{state:ref.state,evidence_refs:ref.evidenceRefs??[],result:ref.result});};
 return {
 async planBounded(ref){const p={organization_id:ref.organizationId};const command=await taskRepository.resolveCommand(p,ref.commandRef);if(!command)throw Error('Command unavailable');const tasks=await taskRepository.list(p);const task=tasks.find(t=>t.command_id===command.id);if(!task)throw Error('Task unavailable');if(['cancelled','failed','completed-verified'].includes(task.state))return {terminal:true,state:task.state};const reference={organizationId:ref.organizationId,taskRef:task.id};if(task.state==='queued')await project({...reference,state:'running'});
 if(typeof assertRuntimeAllowed!=='function')throw Error('Runtime authority gate unavailable');await assertRuntimeAllowed({organizationId:ref.organizationId,jobId:task.id});
 const authority=await resolveAuthority({...reference,actorId:command.actor_id});if(!authority?.allowed){await project({...reference,state:'failed',result:{reason:'authority-revoked'}});return {terminal:true,state:'failed'};}
 if(command.payload.kind==='chief-message'){
 if(typeof analyze!=='function'){await project({...reference,state:'waiting-provider',result:{reason:'No model provider configured'}});return {terminal:true,state:'waiting-provider'};}
 // Provider execution occurs only here, inside a Temporal activity.
 const context=await database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);return {messages:(await tx.query('SELECT id,role,content FROM bt_workspace_messages WHERE organization_id=$1 AND actor_id=$2 AND thread_id=$3 ORDER BY created_at DESC,id DESC LIMIT 40',[ref.organizationId,command.actor_id,command.payload.thread_id])).rows.reverse(),memory:await retrieveCurrentMemory(tx,{organization_id:ref.organizationId,user_id:command.actor_id})};});
 const result=await analyze({command,authority,context,maxSteps:Math.min(authority.maxSteps??3,5),tools:[]});
 const allowedSources=new Set(context.messages.map(m=>`message:${m.id}`).concat(context.memory.flatMap(m=>m.sources)));
 if(result){result.sources=(result.sources??[]).filter(source=>typeof source==='string'&&allowedSources.has(source));result.cards=[{kind:'task-link',task_id:task.id,label:'View analysis task'}];}
 if(!result?.text?.trim()){await project({...reference,state:'waiting-provider',result:{reason:'Provider returned no response'}});return {terminal:true,state:'waiting-provider'};}
 await database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[ref.organizationId]);const thread=(await tx.query('SELECT id FROM bt_workspace_threads WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[ref.organizationId,command.actor_id,command.payload.thread_id])).rows[0];if(!thread)throw Error('Thread unavailable');const existing=(await tx.query("SELECT id FROM bt_workspace_messages WHERE organization_id=$1 AND task_id=$2 AND role='assistant'",[ref.organizationId,task.id])).rows[0];if(!existing){await tx.query("INSERT INTO bt_workspace_messages(id,organization_id,actor_id,thread_id,role,content,sources,cards,task_id) VALUES($1,$2,$3,$4,'assistant',$5,$6,$7,$8)",[randomUUID(),ref.organizationId,command.actor_id,thread.id,result.text,JSON.stringify(result.sources??[]),JSON.stringify(result.cards??[]),task.id]);await tx.query('UPDATE bt_workspace_threads SET revision=revision+1 WHERE organization_id=$1 AND id=$2',[ref.organizationId,thread.id]);await tx.query("INSERT INTO bt_workspace_notifications(id,organization_id,actor_id,kind,content,task_id) VALUES($1,$2,$3,'chief-response',$4,$5)",[randomUUID(),ref.organizationId,command.actor_id,'Chief AI replied to your thread',task.id]);}});
 await project({...reference,state:'verifying'});await project({...reference,state:'completed-verified',evidenceRefs:[`workspace-message:${task.id}`],result:{kind:'chief-response',external_effect:false}});return {terminal:true,state:'completed-verified'};
 }
 if(typeof planIntent!=='function'){await project({...reference,state:'waiting-provider',result:{reason:'No governed intent adapter configured'}});return {terminal:true,state:'waiting-provider'};}
 return planIntent({command,task,authority});
 },project,
 async closeTask(ref){return project(ref);},
 async recheckAuthority(ref){return recheck(ref);},
 async resolveApprovalDecision(ref){const {task}=await scope(ref);if(typeof ref.approvalRef!=='string'||!ref.approvalRef||typeof ref.decisionRef!=='string'||!ref.decisionRef||typeof resolveApprovalDecision!=='function')throw Error('Approval decision resolver unavailable');return resolveApprovalDecision({organizationId:ref.organizationId,taskRef:ref.taskRef,actorId:task.actor_id,approvalRef:ref.approvalRef,decisionRef:ref.decisionRef});},
 async dispatchJournaled(ref){if(!(await recheck(ref))?.allowed)throw Error('Task authority revoked');if(!dispatchJournaled)throw Error('Journal adapter unavailable');return dispatchJournaled(ref);},
 async verifyIndependent(ref){await scope(ref);if(!verifyIndependent)throw Error('Verification adapter unavailable');return verifyIndependent(ref);},
 async observeAuthorized(ref){if(!observeAuthorized)throw Error('Observation adapter unavailable');return observeAuthorized(ref);},
 async recordSourceFindings(ref){if(!recordSourceFindings)throw Error('Finding adapter unavailable');return recordSourceFindings(ref);}
 };
}
