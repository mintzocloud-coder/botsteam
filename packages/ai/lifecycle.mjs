import {randomUUID,createHash} from 'node:crypto';
const must=(ok,message)=>{if(!ok)throw Error(message)};
const text=v=>typeof v==='string'&&v.trim().length>0;
const strings=v=>Array.isArray(v)&&v.every(text)&&new Set(v).size===v.length;
export const migration=`
CREATE TABLE bt_ai_templates(id text NOT NULL, version text NOT NULL, tools jsonb NOT NULL, budget integer NOT NULL CHECK(budget>0), published boolean NOT NULL DEFAULT true,PRIMARY KEY(id,version));
CREATE TABLE bt_ai_governance(organization_id text PRIMARY KEY);
CREATE TABLE bt_ai_staff(id uuid PRIMARY KEY,organization_id text NOT NULL,template_id text NOT NULL,template_version text NOT NULL,tools jsonb NOT NULL,budget integer NOT NULL CHECK(budget>0),state text NOT NULL CHECK(state IN ('active','retired')),FOREIGN KEY(template_id,template_version) REFERENCES bt_ai_templates(id,version),UNIQUE(organization_id,id));
CREATE UNIQUE INDEX bt_ai_active_template ON bt_ai_staff(organization_id,template_id,template_version) WHERE state='active';
CREATE TABLE bt_ai_task_owners(organization_id text NOT NULL,task_id text NOT NULL,staff_id uuid NOT NULL,PRIMARY KEY(organization_id,task_id),FOREIGN KEY(organization_id,staff_id) REFERENCES bt_ai_staff(organization_id,id));
CREATE TABLE bt_ai_findings(id uuid PRIMARY KEY,organization_id text NOT NULL,routine_id text NOT NULL,signal_key text NOT NULL,source_revision text NOT NULL,content_digest text NOT NULL,evidence_refs jsonb NOT NULL,visibility jsonb NOT NULL,observed_at bigint NOT NULL,expires_at bigint NOT NULL CHECK(expires_at>observed_at),summary text NOT NULL,estimated_impact jsonb,snoozed_until bigint, dismissed boolean NOT NULL DEFAULT false,UNIQUE(organization_id,routine_id,signal_key,source_revision));
ALTER TABLE bt_ai_governance ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_ai_governance FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_governance_tenant ON bt_ai_governance USING(organization_id=current_setting('app.organization_id',true)) WITH CHECK(organization_id=current_setting('app.organization_id',true));
ALTER TABLE bt_ai_staff ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_ai_staff FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_staff_tenant ON bt_ai_staff USING(organization_id=current_setting('app.organization_id',true)) WITH CHECK(organization_id=current_setting('app.organization_id',true));
ALTER TABLE bt_ai_task_owners ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_ai_task_owners FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_task_tenant ON bt_ai_task_owners USING(organization_id=current_setting('app.organization_id',true)) WITH CHECK(organization_id=current_setting('app.organization_id',true));
ALTER TABLE bt_ai_findings ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_ai_findings FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_finding_tenant ON bt_ai_findings USING(organization_id=current_setting('app.organization_id',true)) WITH CHECK(organization_id=current_setting('app.organization_id',true));
`;
/** Authenticated principal comes from composition root, never model output or request payload. */
export class StaffRepository{
 constructor(db){this.db=db;}
 async #tenant(p,work){must(text(p.organizationId)&&text(p.actorId),'authenticated scope required');return this.db.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organizationId]);return work(tx);});}
 async publishTemplate(p,t){must(p.canPublishTemplates===true,'release authority required');must(text(t.id)&&text(t.version)&&strings(t.tools)&&Number.isSafeInteger(t.budget)&&t.budget>0,'invalid template');await this.db.query('INSERT INTO bt_ai_templates(id,version,tools,budget) VALUES($1,$2,$3,$4)',[t.id,t.version,JSON.stringify(t.tools),t.budget]);}
 async revokeTemplate(p,id,version){must(p.canPublishTemplates===true,'release authority required');await this.db.query('UPDATE bt_ai_templates SET published=false WHERE id=$1 AND version=$2',[id,version]);}
 async activate(p,id,version){must(p.canGovernStaff===true&&strings(p.allowedTools)&&Number.isSafeInteger(p.budgetLimit)&&p.budgetLimit>0,'staff authority required');return this.#tenant(p,async tx=>{
 await tx.query('INSERT INTO bt_ai_governance(organization_id) VALUES($1) ON CONFLICT DO NOTHING',[p.organizationId]);await tx.query('SELECT organization_id FROM bt_ai_governance WHERE organization_id=$1 FOR UPDATE',[p.organizationId]);
 const template=(await tx.query('SELECT * FROM bt_ai_templates WHERE id=$1 AND version=$2 AND published=true FOR SHARE',[id,version])).rows[0];must(template&&template.tools.every(t=>p.allowedTools.includes(t))&&template.budget<=p.budgetLimit,'template unavailable or exceeds authority');
 const existing=(await tx.query("SELECT * FROM bt_ai_staff WHERE organization_id=$1 AND template_id=$2 AND template_version=$3 AND state='active'",[p.organizationId,id,version])).rows[0];if(existing)return existing;
 const used=Number((await tx.query("SELECT COALESCE(SUM(budget),0) AS used FROM bt_ai_staff WHERE organization_id=$1 AND state='active'",[p.organizationId])).rows[0].used);must(used+template.budget<=p.budgetLimit,'tenant staff budget exceeded');
 await tx.query("INSERT INTO bt_ai_staff(id,organization_id,template_id,template_version,tools,budget,state) VALUES($1,$2,$3,$4,$5,$6,'active') ON CONFLICT(organization_id,template_id,template_version) WHERE state='active' DO NOTHING",[randomUUID(),p.organizationId,id,version,JSON.stringify(template.tools),template.budget]);
 return (await tx.query("SELECT * FROM bt_ai_staff WHERE organization_id=$1 AND template_id=$2 AND template_version=$3 AND state='active'",[p.organizationId,id,version])).rows[0];});}
 async retire(p,id){must(p.canGovernStaff===true,'staff authority required');return this.#tenant(p,tx=>tx.query("UPDATE bt_ai_staff SET state='retired' WHERE organization_id=$1 AND id=$2",[p.organizationId,id]));}
 async assignTask(p,staffId,taskId){must(p.canGovernStaff===true&&text(taskId),'task assignment authority required');return this.#tenant(p,async tx=>{
 const row=(await tx.query("SELECT s.id FROM bt_ai_staff s JOIN bt_ai_templates t ON t.id=s.template_id AND t.version=s.template_version WHERE s.organization_id=$1 AND s.id=$2 AND s.state='active' AND t.published=true FOR SHARE OF s,t",[p.organizationId,staffId])).rows[0];must(row,'staff unavailable');await tx.query('INSERT INTO bt_ai_task_owners(organization_id,task_id,staff_id) VALUES($1,$2,$3)',[p.organizationId,taskId,staffId]);});}
 async taskOwner(p,taskId){return this.#tenant(p,async tx=>(await tx.query('SELECT staff_id FROM bt_ai_task_owners WHERE organization_id=$1 AND task_id=$2',[p.organizationId,taskId])).rows[0]??null);}
 async recordFinding(p,f,now){
 must(Number.isSafeInteger(now)&&[f.routineId,f.signalKey,f.sourceRevision,f.summary].every(text)&&strings(f.evidenceRefs)&&f.evidenceRefs.length>0&&strings(p.allowedEvidenceRefs)&&f.evidenceRefs.every(ref=>p.allowedEvidenceRefs.includes(ref))&&strings(f.visibility)&&f.visibility.includes(p.actorId)&&f.visibility.every(actor=>(p.allowedReaders??[p.actorId]).includes(actor))&&Number.isSafeInteger(f.observedAt)&&f.observedAt<=now&&Number.isSafeInteger(f.expiresAt)&&f.expiresAt>now&&!Object.hasOwn(f,'realizedImpact'),'invalid source finding');
 if(f.estimatedImpact)must(Number.isSafeInteger(f.estimatedImpact.amountMinor)&&/^[A-Z]{3}$/.test(f.estimatedImpact.currency),'invalid impact estimate');
 return this.#tenant(p,async tx=>{
 const digest=createHash('sha256').update(JSON.stringify([f.summary,[...f.evidenceRefs].sort(),[...f.visibility].sort(),f.observedAt,f.expiresAt,f.estimatedImpact?.amountMinor??null,f.estimatedImpact?.currency??null])).digest('hex');
 const id=randomUUID();await tx.query('INSERT INTO bt_ai_findings(id,organization_id,routine_id,signal_key,source_revision,content_digest,evidence_refs,visibility,observed_at,expires_at,summary,estimated_impact) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(organization_id,routine_id,signal_key,source_revision) DO NOTHING',[id,p.organizationId,f.routineId,f.signalKey,f.sourceRevision,digest,JSON.stringify(f.evidenceRefs),JSON.stringify(f.visibility),f.observedAt,f.expiresAt,f.summary,JSON.stringify(f.estimatedImpact??null)]);
 const row=(await tx.query('SELECT * FROM bt_ai_findings WHERE organization_id=$1 AND routine_id=$2 AND signal_key=$3 AND source_revision=$4 AND visibility ? $5',[p.organizationId,f.routineId,f.signalKey,f.sourceRevision,p.actorId])).rows[0];must(row,'finding inaccessible');must(row.content_digest===digest,'source revision conflict');return row;});}
 async listFindings(p,now){must(Number.isSafeInteger(now),'invalid observation time');return this.#tenant(p,async tx=>(await tx.query('SELECT * FROM bt_ai_findings WHERE organization_id=$1 AND visibility ? $2 AND dismissed=false AND expires_at>$3 AND (snoozed_until IS NULL OR snoozed_until<=$3) ORDER BY observed_at,id',[p.organizationId,p.actorId,now])).rows);}
 async snooze(p,id,until,now){must(Number.isSafeInteger(until)&&Number.isSafeInteger(now)&&until>now,'invalid snooze');return this.#tenant(p,async tx=>{const result=await tx.query('UPDATE bt_ai_findings SET snoozed_until=$4 WHERE organization_id=$1 AND id=$2 AND visibility ? $3 AND expires_at>$5 RETURNING id',[p.organizationId,id,p.actorId,until,now]);must(result.rows.length===1,'finding inaccessible');});}
 async dismiss(p,id){return this.#tenant(p,async tx=>{const result=await tx.query('UPDATE bt_ai_findings SET dismissed=true WHERE organization_id=$1 AND id=$2 AND visibility ? $3 RETURNING id',[p.organizationId,id,p.actorId]);must(result.rows.length===1,'finding inaccessible');});}
}
