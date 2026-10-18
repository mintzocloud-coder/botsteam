const requireValue=(ok,message)=>{if(!ok)throw new Error(message)};
/** Pure policy boundary; model output cannot grant authority. */
export function delegate(parent,children,now){
 requireValue(Number.isInteger(parent.depth)&&parent.depth>=0&&parent.depth<2&&Array.isArray(children)&&children.length<=3,'delegation bound exceeded');
 requireValue(Number.isFinite(parent.remainingBudget)&&parent.remainingBudget>=0&&Number.isFinite(parent.deadline)&&Number.isFinite(now)&&parent.deadline>now,'invalid parent bounds');
 requireValue(children.reduce((n,c)=>n+c.budget,0)<=parent.remainingBudget,'budget exceeded');
 return children.map((c,index)=>{
 requireValue(c.objective && c.templateVersion && c.outputSchema,'incomplete delegation');
 requireValue(Number.isFinite(c.budget)&&c.budget>0&&Number.isFinite(c.deadline)&&c.deadline>now&&c.deadline<=parent.deadline,'invalid resource bounds');
 requireValue(c.tools.every(t=>parent.tools.includes(t)),'tool escalation');
 requireValue(c.evidenceRefs.length>0&&c.evidenceRefs.every(e=>parent.evidenceRefs.includes(e)),'untrusted evidence');
 return structuredClone({...c,id:`${parent.id}/${index}`,organizationId:parent.organizationId,supervisorId:parent.id,depth:parent.depth+1});
 });
}
export function retrieveMemory(facts,{organizationId,actorId,now}){
 return facts.filter(f=>f.organizationId===organizationId&&f.visibility?.includes(actorId)&&!f.deletedAt&&(!f.expiresAt||f.expiresAt>now)&&f.evidenceRefs?.length).map(f=>structuredClone(f));
}
export function buildBrief(findings,now){
 const unique=new Map();
 for(const finding of findings){
 requireValue(finding.id&&finding.evidenceRefs?.length&&Number.isFinite(finding.observedAt)&&finding.observedAt<=now&&finding.validUntil>now,'missing or stale evidence');
 unique.set(finding.id,{...structuredClone(finding),impactKind:'estimated'});
 }
 return {status:unique.size?'source-backed':'no-data',generatedAt:now,items:[...unique.values()]};
}
export async function boundedAnalysis(context,analyze){
 requireValue(Number.isInteger(context.steps)&&context.steps>=0&&Number.isFinite(context.remainingBudget)&&context.remainingBudget>=0&&Number.isInteger(context.maxSteps??20)&&(context.maxSteps??20)>0,'invalid analysis bounds');
 if(context.steps>=Math.min(context.maxSteps??20,20)||context.remainingBudget<=0)return {status:'checkpoint-required',nextAction:'Review partial evidence and renew bounded task budget'};
 const result=await analyze({maxSteps:Math.min(20-context.steps,context.maxSteps??20),budget:context.remainingBudget});
 return {status:'analyzed',result};
}
