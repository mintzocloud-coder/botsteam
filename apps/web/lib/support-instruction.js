/** Persist the exact command only after a fresh read confirms the reviewed case. */
export async function submitSupportInstruction(request,{record,action,reason,assignee,authorized}){
 if(authorized!==true)throw Error('Confirm authorization for this exact case command.');
 if(!['resolve','reopen','assign'].includes(action)||!record?.id)throw Error('Unsupported support command.');
 const path='business/support/'+encodeURIComponent(record.id),latest=(await request(path)).data;
 if(!latest||latest.id!==record.id||latest.revision!==record.revision||!record.digest||latest.digest!==record.digest||latest.source?.id!==record.source?.id||latest.source?.revision!==record.source?.revision)throw Error('Case changed. Refresh and review the latest revision and source.');
 let input;
 if(action==='assign'){
  const result=(await request('team')).data;const members=Array.isArray(result)?result:result?.members??result?.items??[];
  if(!members.some(member=>member.active===true&&member.user_id===assignee))throw Error('Select a current active workspace member.');
  input={expectedRevision:latest.revision,changes:{assignee}};
 }else{
  if(typeof reason!=='string'||!reason.trim()||reason.length>4096)throw Error('Enter a reason for this case transition.');
  if((action==='resolve'&&latest.payload?.lifecycle==='resolved')||(action==='reopen'&&latest.payload?.lifecycle!=='resolved'))throw Error('Case lifecycle changed. Refresh before continuing.');
  input={expectedRevision:latest.revision,reason};
 }
 Object.values(input).filter(value=>value&&typeof value==='object').forEach(Object.freeze);Object.freeze(input);
 const source=(await request('sources','POST',{name:'Support case '+action,kind:'manual',content:{input}})).data;
 if(typeof source?.id!=='string'||!source.id)throw Error('Authorized command source was not confirmed.');
 return request(path+'/'+(action==='assign'?'update':action),'POST',{sourceId:source.id,input});
}
