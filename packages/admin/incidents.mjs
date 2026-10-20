const text=(value,max=4000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const scopes=/^(global|tenant:[a-zA-Z0-9_-]+|job:[a-zA-Z0-9_-]+)$/;
const references=value=>Array.isArray(value)&&value.length<=100&&value.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id))&&new Set(value).size===value.length;
function incidentImpact(body){
 const serviceImpact=body.serviceImpact??{status:'unknown',services:[],summary:'Service impact has not been assessed.'};
 const customerImpact=body.customerImpact??{status:'unknown',tenantIds:[],affectedCount:null,summary:'Customer impact has not been assessed.'};
 if(!serviceImpact||Array.isArray(serviceImpact)||Object.keys(serviceImpact).some(k=>!['status','services','summary'].includes(k))||!['unknown','none','degraded','unavailable'].includes(serviceImpact.status)||!references(serviceImpact.services)||!text(serviceImpact.summary)||(['degraded','unavailable'].includes(serviceImpact.status)&&!serviceImpact.services.length)||(serviceImpact.status==='none'&&serviceImpact.services.length))throw Error('Invalid incident service impact');
 if(!customerImpact||Array.isArray(customerImpact)||Object.keys(customerImpact).some(k=>!['status','tenantIds','affectedCount','summary'].includes(k))||!['unknown','none','affected'].includes(customerImpact.status)||!references(customerImpact.tenantIds)||!text(customerImpact.summary)||(customerImpact.affectedCount!==null&&(!Number.isSafeInteger(customerImpact.affectedCount)||customerImpact.affectedCount<0))||(customerImpact.affectedCount!==null&&customerImpact.affectedCount<customerImpact.tenantIds.length)||(customerImpact.status==='none'&&(customerImpact.tenantIds.length||customerImpact.affectedCount!==0))||(customerImpact.status==='affected'&&!customerImpact.tenantIds.length&&!(customerImpact.affectedCount>0)))throw Error('Invalid incident customer impact');
 if(body.scope.startsWith('tenant:')&&(customerImpact.tenantIds.some(id=>id!==body.scope.slice(7))||customerImpact.affectedCount>1))throw Error('Customer impact exceeds incident tenant scope');
 return {serviceImpact:{...serviceImpact,services:[...serviceImpact.services]},customerImpact:{...customerImpact,tenantIds:[...customerImpact.tenantIds]}};
}
export function incidentDraft(body){
 const allowed=['id','title','summary','severity','scope','communications','serviceImpact','customerImpact'];
 if(Object.keys(body).some(key=>!allowed.includes(key))||!text(body.title,200)||!text(body.summary)||!['critical','high','medium','low'].includes(body.severity)||!scopes.test(body.scope??''))throw Error('Invalid incident draft');
 const communications=body.communications??[];
 if(!Array.isArray(communications)||communications.length>20||communications.some(d=>!d||Object.keys(d).some(k=>!['audience','subject','body'].includes(k))||!text(d.audience,200)||!text(d.subject,200)||!text(d.body)))throw Error('Invalid incident communication draft');
 return {...body,...incidentImpact(body),communications:communications.map(d=>({...d,state:'draft',deliveryEnabled:false}))};
}
export async function transitionIncident({current,body,op,actor,can,verifyEvidence,runtimeControl,client,now}){
 const transitions={ack:['open','acknowledged'],contain:['acknowledged','contained'],recover:['contained','recovered'],resume:['recovered','resumed'],close:['resumed','closed']};
 const t=transitions[op];if(!t||t[0]!==current.state)return {error:'Invalid incident transition',status:409};
 if(Object.keys(body).some(k=>!['expectedVersion','reason','evidence','postmortem'].includes(k))||!text(body.reason))return {error:'Typed incident action and reason required',status:422};
 if(op==='contain'&&!can('operations:write'))return {error:'Runtime containment permission required',status:403};
 if(op==='resume'&&!can('operations:review'))return {error:'Runtime resume review permission required',status:403};
 let next={...current.body};let reviewer=current.reviewer;
 if(['recover','resume'].includes(op)){
  const switchRow=(await client.query('SELECT contained FROM botsteam_admin.kill_switches WHERE scope=$1 FOR UPDATE',[current.body.scope])).rows[0];if(switchRow?.contained!==true)return {error:'Current runtime containment required',status:409};
  if(op==='resume'){const blockers=await client.query("SELECT id FROM botsteam_admin.resources WHERE section='incidents' AND id<>$1 AND state IN ('contained','recovered') AND body->>'scope'=$2",[current.id,current.body.scope]);if(blockers.rows.length)return {error:'Another incident requires containment',status:409};}
  if(!can('incidents:review')||[current.created_by,current.body.containedBy,...(op==='resume'?[current.body.recoveredBy]:[])].includes(actor.userId))return {error:'Independent incident reviewer required',status:403};
  if(!Array.isArray(body.evidence)||!body.evidence.length||body.evidence.some(e=>!e||typeof e.id!=='string')||await verifyEvidence({kind:`incident-${op}`,id:current.id,release:{version:current.version,state:current.state,body:current.body},evidence:body.evidence,actor,action:op,client,independentOf:[current.created_by,current.body.containedBy,current.body.recoveredBy].filter(Boolean)})!==true)return {error:'Current independent incident evidence required',status:422};
  reviewer=actor.userId;next[op==='recover'?'recoveredBy':'resumedBy']=actor.userId;
  next[`${op}Evidence`]=body.evidence.map(e=>({id:e.id}));
 }
 if(['contain','resume'].includes(op)){
  const result=await runtimeControl({id:current.id,action:op,admin:actor,body:{scope:current.body.scope,reason:body.reason},client});
  if(result?.applied!==true||result.scope!==current.body.scope||result.contained!==(op==='contain'))throw Object.assign(Error('Runtime containment action unavailable'),{status:503});
  next.lastRuntimeResult=result;if(op==='contain')next.containedBy=actor.userId;
 }
 if(op==='close'){
  const controls=await client.query('SELECT scope,contained FROM botsteam_admin.kill_switches WHERE scope=ANY($1::text[]) ORDER BY scope FOR SHARE',[[...new Set(['global',current.body.scope])]]);if(controls.rows.some(row=>row.contained))return {error:'Incident scope is currently contained',status:409};
  const pm=body.postmortem;
  if(!pm||Object.keys(pm).some(k=>!['rootCause','impact','correctiveActions'].includes(k))||!text(pm.rootCause)||!text(pm.impact)||!Array.isArray(pm.correctiveActions)||!pm.correctiveActions.length||pm.correctiveActions.length>50||pm.correctiveActions.some(a=>!text(a)))return {error:'Postmortem required',status:422};
  next.postmortem=pm;
 }
 next.history=[...(next.history??[]),{action:op,actor:actor.userId,at:now().toISOString(),reason:body.reason}];
 return {state:t[1],next,reviewer};
}
