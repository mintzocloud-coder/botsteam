import {randomUUID} from 'node:crypto';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
import {delegate} from './governance.mjs';
import {canonicalize} from '../policy/index.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=10000;
const strings=v=>Array.isArray(v)&&v.every(text)&&new Set(v).size===v.length;
const fail=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};
export const workforceMigration=`
CREATE TABLE bt_workforce_locks(organization_id uuid PRIMARY KEY);
CREATE TABLE bt_workforce_staff(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,template_id text NOT NULL,template_version text NOT NULL,tools jsonb NOT NULL,budget integer NOT NULL CHECK(budget>0),state text NOT NULL CHECK(state IN ('active','retired')),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,actor_id,id));
CREATE UNIQUE INDEX bt_workforce_active ON bt_workforce_staff(organization_id,actor_id,template_id,template_version) WHERE state='active';
CREATE TABLE bt_workforce_delegations(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,staff_id uuid NOT NULL,task_id uuid NOT NULL,contract jsonb NOT NULL,state text NOT NULL DEFAULT 'proposed' CHECK(state='proposed'),created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(organization_id,actor_id,staff_id) REFERENCES bt_workforce_staff(organization_id,actor_id,id),FOREIGN KEY(organization_id,task_id) REFERENCES bt_tasks(organization_id,id),UNIQUE(organization_id,actor_id,staff_id,task_id));
`+['locks','staff','delegations'].map(name=>`ALTER TABLE bt_workforce_${name} ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_workforce_${name} FORCE ROW LEVEL SECURITY;CREATE POLICY workforce_${name}_tenant ON bt_workforce_${name} USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);`).join('\n');
/** Registry and policy are supplied exclusively by the authenticated composition root. */
export function createStaffManagementHandler({db,resolvePrincipal,resolvePolicy,resolveRegistry,validateContract}){
 const database=transactionalDatabase(db);
 const reply=(data,status=200)=>Response.json({data,error:null,metadata:{request_id:randomUUID()}},{status});
 return async request=>{const [kind,id,action,...extra]=new URL(request.url).pathname.replace(/^\/api\/v1\//,'').split('/');if(kind!=='staff')return null;
 try{
 const p=await resolvePrincipal(request);if(!uuid(p?.organization_id)||!uuid(p?.user_id))fail(401,'UNAUTHENTICATED','Authentication required');
 if(extra.length)fail(404,'NOT_FOUND','Resource not found');
 const b=request.method==='POST'?await request.json():{};
 return await database.transaction(async tx=>{
 await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
 const policy=typeof resolvePolicy==='function'?await resolvePolicy(p,tx):null;
 if(!policy||policy.canGovernStaff!==true||!strings(policy.allowedTools)||!Number.isSafeInteger(policy.budgetLimit)||policy.budgetLimit<=0||!Number.isSafeInteger(policy.capacityLimit)||policy.capacityLimit<0)fail(403,'STAFF_POLICY_REQUIRED','Explicit staff authority and limits required');
 const rows=async(sql,args)=>(await tx.query(sql,args)).rows;
 if(request.method==='GET'&&!id)return reply(await rows('SELECT * FROM bt_workforce_staff WHERE organization_id=$1 AND actor_id=$2 ORDER BY created_at,id',[p.organization_id,p.user_id]));
 if(request.method==='GET'&&id==='templates'&&!action){const catalog=typeof resolveRegistry==='function'?await resolveRegistry(p,tx):[];return reply((Array.isArray(catalog)?catalog:[]).filter(t=>t.published===true).map(t=>({id:t.id,version:t.version,name:t.name??t.id,tools:t.tools,outputSchema:t.outputSchema})));}
 if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Unsupported staff operation');
 await tx.query('INSERT INTO bt_workforce_locks(organization_id) VALUES($1) ON CONFLICT DO NOTHING',[p.organization_id]);await tx.query('SELECT organization_id FROM bt_workforce_locks WHERE organization_id=$1 FOR UPDATE',[p.organization_id]);
 const registry=typeof resolveRegistry==='function'?await resolveRegistry(p,tx):null;
 const approved=(templateId,version)=>{
 const t=Array.isArray(registry)?registry.find(t=>t.id===templateId&&t.version===version&&t.published===true):null;
 if(!t||!strings(t.tools)||!Number.isSafeInteger(t.budget)||t.budget<=0||t.budget>policy.budgetLimit||t.tools.some(tool=>!policy.allowedTools.includes(tool)))fail(403,'TEMPLATE_UNAVAILABLE','Published template exceeds current authority or is unavailable');return t;
 };
 if(id==='activate'&&!action){
 if(!text(b.template_id)||!text(b.template_version))fail(422,'INVALID_INPUT','Template id and version required');
 const t=approved(b.template_id,b.template_version);
 const existing=(await rows("SELECT * FROM bt_workforce_staff WHERE organization_id=$1 AND actor_id=$2 AND template_id=$3 AND template_version=$4 AND state='active'",[p.organization_id,p.user_id,t.id,t.version]))[0];if(existing)return reply(existing);
 const used=(await rows("SELECT count(*) AS count,COALESCE(sum(budget),0) AS budget FROM bt_workforce_staff WHERE organization_id=$1 AND state='active'",[p.organization_id]))[0];
 if(Number(used.count)>=policy.capacityLimit||Number(used.budget)+t.budget>policy.budgetLimit)fail(409,'STAFF_LIMIT_EXCEEDED','Active staff capacity or budget exceeded');
 return reply((await rows("INSERT INTO bt_workforce_staff(id,organization_id,actor_id,template_id,template_version,tools,budget,state) VALUES($1,$2,$3,$4,$5,$6,$7,'active') RETURNING *",[randomUUID(),p.organization_id,p.user_id,t.id,t.version,JSON.stringify(t.tools),t.budget]))[0],201);
 }
 if(!uuid(id))fail(404,'NOT_FOUND','Staff not found');
 const staff=(await rows('SELECT * FROM bt_workforce_staff WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[p.organization_id,p.user_id,id]))[0];if(!staff)fail(404,'NOT_FOUND','Staff not found');
 if(action==='retire')return reply((await rows("UPDATE bt_workforce_staff SET state='retired' WHERE organization_id=$1 AND actor_id=$2 AND id=$3 RETURNING *",[p.organization_id,p.user_id,id]))[0]);
 if(action==='delegations'){
 if(staff.state!=='active')fail(409,'STAFF_RETIRED','Staff is retired');const t=approved(staff.template_id,staff.template_version);
 if(!uuid(b.task_id)||!b.contract||typeof validateContract!=='function')fail(422,'INVALID_CONTRACT','Task and typed delegation contract required');
 const task=(await rows('SELECT * FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND id=$3 FOR UPDATE',[p.organization_id,p.user_id,b.task_id]))[0];if(!task)fail(404,'NOT_FOUND','Task not found');
 if(['completed-verified','failed','cancelled'].includes(task.state))fail(409,'TASK_TERMINAL','Task is terminal');
 const c=b.contract;
 if(!strings(c.tools)||!strings(c.evidenceRefs)||c.templateVersion!==t.version||c.outputSchema!==t.outputSchema||!text(c.outputSchema)||!Number.isSafeInteger(c.budget)||c.budget>Math.min(staff.budget,t.budget)||!Number.isSafeInteger(c.deadline))fail(422,'INVALID_CONTRACT','Invalid typed delegation bounds');
 const now=Date.now();try{delegate({id:task.id,organizationId:p.organization_id,depth:0,remainingBudget:Math.min(staff.budget,t.budget),deadline:c.deadline,tools:t.tools.filter(tool=>staff.tools.includes(tool)),evidenceRefs:task.evidence_refs},[c],now);}catch{fail(422,'INVALID_CONTRACT','Delegation exceeds task evidence or staff bounds');}
 if(await validateContract(c,{principal:p,task,staff,template:t,policy,tx})!==true)fail(422,'INVALID_CONTRACT','Contract validation failed');
 const existing=(await rows('SELECT * FROM bt_workforce_delegations WHERE organization_id=$1 AND actor_id=$2 AND staff_id=$3 AND task_id=$4',[p.organization_id,p.user_id,id,task.id]))[0];
 if(existing){if(canonicalize(existing.contract)!==canonicalize(c))fail(409,'DELEGATION_CONFLICT','Task already delegated with another contract');return reply(existing);}
 const reserved=(await rows("SELECT COALESCE(sum((contract->>'budget')::integer),0) AS budget FROM bt_workforce_delegations WHERE organization_id=$1 AND actor_id=$2 AND staff_id=$3",[p.organization_id,p.user_id,id]))[0];
 if(Number(reserved.budget)+c.budget>Math.min(staff.budget,t.budget))fail(409,'DELEGATION_BUDGET_EXCEEDED','Staff delegation budget already reserved');
 return reply((await rows('INSERT INTO bt_workforce_delegations(id,organization_id,actor_id,staff_id,task_id,contract) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[randomUUID(),p.organization_id,p.user_id,id,task.id,JSON.stringify(c)]))[0],201);
 }
 fail(405,'METHOD_NOT_ALLOWED','Unsupported staff operation');
 });
 }catch(error){return Response.json({data:null,error:{code:error.code??'INTERNAL_ERROR',message:error.status?error.message:'Staff request failed'},metadata:{request_id:randomUUID()}},{status:error.status??500});}
 };
}
