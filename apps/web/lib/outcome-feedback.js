import {createWorkCenterReader} from './work-center.js';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function feedbackPayload(task,{requestId,rating,useful,correction,confirmed}){
 if(task?.state!=='completed-verified'||!uuid(task.id)||!uuid(task.organizationId)||!Number.isSafeInteger(task.revision)||!confirmed||!uuid(requestId)||!Number.isSafeInteger(rating)||rating<1||rating>5||typeof useful!=='boolean'||typeof correction!=='string'||correction.length>2000)throw Error('Review feedback for the exact verified task before saving.');
 return {requestId,taskId:task.id,expectedRevision:task.revision,rating,useful,correction:correction.trim()};
}
export function createOutcomeFeedbackClient(fetchImpl=fetch){
 const read=createWorkCenterReader(fetchImpl);
 const fresh=async task=>{const current=await read(task.id);if(current.organizationId!==task.organizationId||current.task.state!=='completed-verified'||current.task.revision!==task.revision)throw Error('Task or organization changed. Refresh work before recording feedback.');};
 const response=async(task,method,body)=>{
  const result=await fetchImpl('/api/domain/outcome-feedback'+(method==='GET'?'/'+task.id:''),{method,cache:'no-store',headers:{'content-type':'application/json','x-organization-id':task.organizationId},...(body?{body:JSON.stringify(body)}:{})}),value=await result.json();
  if(!result.ok)throw Error('Current verified evidence is unavailable or changed. Refresh the task and review its sources.');
  return value.data;
 };
 const valid=(value,task)=>value&&value.taskId===task.id&&value.taskRevision===task.revision&&value.classification==='user-reported-on-verified-task'&&value.businessOutcomeVerified===false&&value.policyChanged===false&&Number.isSafeInteger(value.rating)&&value.rating>=1&&value.rating<=5&&typeof value.useful==='boolean'&&typeof value.correction==='string';
 return {
  async list(task){await fresh(task);const rows=await response(task,'GET');if(!Array.isArray(rows)||rows.some(x=>!valid(x,task)))throw Error('Feedback response is invalid.');return rows;},
  async submit(task,form){const body=feedbackPayload(task,form);await fresh(task);const session=await fetchImpl('/api/session',{cache:'no-store'}),identity=await session.json();if(!session.ok||identity?.data?.organization_id!==task.organizationId)throw Error('Organization changed. Refresh work before saving feedback.');const saved=await response(task,'POST',body);if(!valid(saved,task)||saved.id!==body.requestId)throw Error('Feedback response is invalid.');return saved;}
 };
}
