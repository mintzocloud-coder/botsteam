const fail=message=>{throw Error(message);};
const validScope=value=>typeof value==='string'&&/^(global|tenant:[A-Za-z0-9_-]{1,160}|job:[A-Za-z0-9_-]{1,160})$/.test(value);
export const operationActions={queued:['contain','cancel'],contained:['resume','cancel'],active:['contain','cancel'],cancelled:[]};
export function operationDraft(form){
 if(typeof form.title!=='string'||!form.title.trim()||form.title.length>200||typeof form.reason!=='string'||!form.reason.trim()||form.reason.length>2000||!validScope(form.scope))fail('Use a title, exact scope and bounded reason.');
 return {title:form.title.trim(),scope:form.scope,reason:form.reason.trim()};
}
export async function operationSession(request){
 const session=(await request('admin/session')).data;
 if(!session?.userId||session.audience!=='botsteam-super-admin'||!Array.isArray(session.allowedActions))fail('Separate verified admin session required.');
 return session;
}
export function operationAllowed(session,permission){return session?.allowedActions?.includes('*')||session?.allowedActions?.includes(permission);}
export async function operationAction(request,{row,action,reason,evidenceIds='',confirmed=false}){
 if(confirmed!==true)fail('Review and confirm the exact runtime scope.');
 if(!operationActions[row?.state]?.includes(action)||!row?.id||!Number.isSafeInteger(row.version)||!validScope(row.body?.scope))fail('Unsupported current operation state or scope.');
 if(typeof reason!=='string'||!reason.trim()||reason.length>2000)fail('A bounded action reason is required.');
 const session=await operationSession(request);if(!operationAllowed(session,'operations:write')||session.mfaFresh===false)fail('Current runtime write permission and fresh MFA required.');
 if(action==='resume'&&(session.userId===row.created_by||!operationAllowed(session,'operations:review')))fail('Independent operations reviewer required.');
 const path='admin/operations/'+encodeURIComponent(row.id),current=(await request(path)).data.items?.[0];
 if(!current||current.id!==row.id||current.version!==row.version||current.state!==row.state||current.body?.scope!==row.body.scope)fail('Operation changed. Reload and review the current version.');
 const body={expectedVersion:row.version,scope:row.body.scope,reason:reason.trim()};
 if(action==='resume'){const ids=evidenceIds.split(/[\s,]+/).filter(Boolean);if(!ids.length||ids.length>50||new Set(ids).size!==ids.length||ids.some(id=>!/^[A-Za-z0-9_-]{1,160}$/.test(id)))fail('Use existing independent recovery evidence references.');body.evidence=ids.map(id=>({id}));}
 return request(path+'/'+action,'POST',body);
}
