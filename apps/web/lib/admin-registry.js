export const registryKinds=['providers','models','mcp','tools','skills','templates'];
const common=[['version','Release version','text',true],['name','Name','text'],['description','Description','textarea'],['tenantIds','Enabled organization IDs (one per line)','list']];
const fields={
 providers:[['providerId','Provider ID','text',true],['credentialVaultRef','Versioned vault reference','vault',true],['regions','Regions','list',true],['dataRestrictions','Data restrictions','list']],
 models:[['providerId','Provider ID','text',true],['modelId','Model ID','text',true],['regions','Regions','list',true],['dataRestrictions','Data restrictions','list'],['kinds','Allowed workload kinds','list',true]],
 mcp:[['connectorId','Connector ID','text',true],['regions','Regions','list',true],['capabilities','Capabilities','list']],
 tools:[['connectorId','Connector ID','text',true],['toolId','Tool ID','text',true],['scope','Scope','text',true],['operation','Operation','text',true],['schemaHash','Schema SHA-256','hash',true],['policyReference','Policy reference','text',true],['policyVersion','Policy version','text',true],['risk','Risk class','risk',true],['intentSchemaVersion','Intent schema version','integer'],['approvalTimeoutSeconds','Approval timeout seconds','integer'],['bounds','Numeric bounds (name=value, one per line)','bounds']],
 skills:[['toolId','Skill tool ID','text',true],['scope','Scope','text',true],['schemaHash','Schema SHA-256','hash',true],['capabilities','Capabilities','list']],
 templates:[['tools','Allowed tool IDs','list',true],['budget','Budget limit','integer',true],['outputSchema','Output schema reference','text',true]]
};
const fail=message=>{throw Error(message);};
const text=(v,max=10000)=>typeof v==='string'&&v.length<=max;
const refs=v=>{const result=String(v??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(result.length>100||new Set(result).size!==result.length||result.some(x=>x.length>500))fail('Use bounded, unique values.');return result;};
export function registryFields(kind){if(!registryKinds.includes(kind))fail('Unknown registry.');return [...common,...fields[kind]];}
export function blankRegistryForm(kind){return Object.fromEntries([['releaseId',''],...registryFields(kind).map(([key])=>[key,''])]);}
export function registryForm(kind,row){
 const form=blankRegistryForm(kind),body=row?.body||{};
 const known=new Set(['id','expectedVersion','evidence',...registryFields(kind).map(([key])=>key)]);
 if(Object.keys(body).some(key=>!known.has(key)))fail('This release contains structured settings outside this editor. Create a separately reviewed release through the supported control interface.');
 form.releaseId=row.id;
 for(const [key,,type]of registryFields(kind)){
  const value=body[key];if(value===undefined)continue;
  if(type==='list'){if(!Array.isArray(value)||value.some(v=>!text(v,500)))fail('Unsupported list configuration.');form[key]=value.join('\n');}
  else if(type==='bounds'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([k,v])=>!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)||typeof v!=='number'||!Number.isFinite(v)))fail('Unsupported numeric bounds.');form[key]=Object.entries(value).map(([k,v])=>k+'='+v).join('\n');}
  else{if(!['string','number'].includes(typeof value))fail('Unsupported structured release field.');form[key]=String(value);}
 }
 return form;
}
export function registryDraft(kind,form){
 if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(form.releaseId||''))fail('Use a distinct bounded release reference.');
 const body={id:form.releaseId};
 for(const [key,label,type,required]of registryFields(kind)){
  const value=form[key]??'';if(!text(value))fail('Invalid '+label+'.');if(!value.trim()){if(required)fail(label+' is required.');if(type==='list')body[key]=[];continue;}
  if(type==='list'){body[key]=refs(value);if(required&&!body[key].length)fail(label+' is required.');}
  else if(type==='integer'){const n=Number(value);if(!/^\d+$/.test(value)||!Number.isSafeInteger(n)||n<1||key==='approvalTimeoutSeconds'&&n>86400)fail('Use a bounded positive integer for '+label+'.');body[key]=n;}
  else if(type==='bounds'){const entries=refs(value).map(line=>{const match=/^([A-Za-z][A-Za-z0-9_]{0,63})=(-?\d+(?:\.\d+)?)$/.exec(line);if(!match||!Number.isFinite(Number(match[2])))fail('Use numeric name=value bounds.');return [match[1],Number(match[2])];});if(new Set(entries.map(([k])=>k)).size!==entries.length)fail('Duplicate bound name.');body[key]=Object.fromEntries(entries);}
  else{if(type==='vault'&&!/^vault:[A-Za-z0-9/_:.\-]+@[A-Za-z0-9_.\-]+$/.test(value))fail('Use a versioned vault reference, never a credential value.');if(type==='hash'&&!/^[a-f0-9]{64}$/.test(value))fail('Use an exact lowercase SHA-256.');if(type==='risk'&&!['read','draft','marketplace-write','financial-write'].includes(value))fail('Select the approved risk classification.');body[key]=value;}
 }
 return body;
}
export const releaseAction={draft:'review',review:'validate',validated:'publish',published:'revoke'};
export async function transitionRegistry(request,{kind,row,action,evidenceIds='',session}){
 if(!registryKinds.includes(kind)||releaseAction[row?.state]!==action)fail('Invalid current release action.');
 if(!session?.userId||session.audience!=='botsteam-super-admin')fail('Separate admin session required.');
 const permissions=session.allowedActions||[];const can=p=>permissions.includes('*')||permissions.includes(p);
 if(!can('registries:write'))fail('Current registry write permission required.');
 if(['validate','publish'].includes(action)&&(row.created_by===session.userId||!can('registries:review')))fail('Independent registry reviewer required.');
 const path='admin/registries/'+kind+'/'+encodeURIComponent(row.id);
 const result=await request(path);const current=result.data?.items?.[0];
 if(!current||current.id!==row.id||current.version!==row.version||current.state!==row.state)fail('Release changed. Reload and review its current version.');
 const body={expectedVersion:row.version};
 if(['validate','publish'].includes(action)){const ids=evidenceIds.split(/[\s,]+/).filter(Boolean);if(!ids.length||ids.length>50||new Set(ids).size!==ids.length||ids.some(id=>!/^[A-Za-z0-9_-]{1,160}$/.test(id)))fail('Use existing independent evidence record references.');body.evidence=ids.map(id=>({id}));}
 return request(path+'/'+action,'POST',body);
}
