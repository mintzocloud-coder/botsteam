/** @typedef {{id:string,integration_id:string,region:string,seller_id?:string,marketplace_id?:string,state:string,revision?:string|number,health?:{outcome?:string,evidence_level?:string,revision?:string|number,observed_at?:string}}} Connection */
export const connectionData=result=>result?.data??result;
export const connectionItems=result=>{const data=connectionData(result);return Array.isArray(data)?data:[];};
export function connectionRevision(row){const revision=row?.revision;return (typeof revision==='string'&&/^\d+$/.test(revision))||(Number.isSafeInteger(revision)&&revision>=0)?String(revision):null;}
export function connectionEvidence(level){return level==='live-read'?'Provider read evidence':level==='fixture'?'Fixture evidence — provider connection unverified':'Unverified';}
export function currentConnectionHealth(row){const health=row?.health;if(!health||connectionRevision(row)===null||String(health.revision)!==connectionRevision(row))return 'Current health has not been checked';return ({healthy:'Healthy at last check',unavailable:'Provider read unavailable',requires_reauthorization:'Reauthorization required'})[health.outcome]??'Current health unavailable';}
export function authorizationLink(result){const value=connectionData(result)?.authorization_url;if(typeof value!=='string')return null;try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}}
export function connectionAction(row,action){
 if(!row?.id||!['test','refresh','reconnect','revoke'].includes(action))throw Error('Select a connection and supported action.');
 if(action==='test'||action==='refresh'){
  const revision=connectionRevision(row);if(revision===null)throw Error('Current connection revision is unavailable. Reload connections.');
  if(row.state!=='connected')throw Error('This connection requires authorization before checking or refreshing credentials.');
  return action==='test'?{path:'connection-tests',body:{connection_id:row.id,revision}}:{path:`connections/${encodeURIComponent(row.id)}/reconnect`,body:{action:'refresh',revision}};
 }
 return {path:`connections/${encodeURIComponent(row.id)}/${action}`,body:{}};
}
export async function runConnectionAction(request,row,action){
 const current=connectionItems(await request('connections')).find(item=>item.id===row.id);
 if(!current)throw Error('Connection is no longer available. Reload connections.');
 if(['test','refresh'].includes(action)&&connectionRevision(current)!==connectionRevision(row))throw Error('Connection changed. Reload and review its current revision.');
 const command=connectionAction(current,action);return request(command.path,'POST',command.body);
}

export function connectionError(error){const message=error?.message??'';if(/^(Connection changed\.|Current connection revision is unavailable\.|Connection is no longer available\.|This connection requires authorization|Select a published provider and region\.)/.test(message))return message;if(/revision_conflict/i.test(message))return 'Connection changed. Reload and review its current revision.';if(/authority|membership|entitlement|forbidden/i.test(message))return 'Connection action is held by current access or provider policy. Contact your administrator.';return 'Connection request unavailable. Reload connections or contact your administrator.';}
