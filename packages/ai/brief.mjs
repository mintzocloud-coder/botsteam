import {canonicalize} from '../policy/index.mjs';
import {randomUUID} from 'node:crypto';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
export const briefMigration=`CREATE TABLE bt_brief_observations(id uuid PRIMARY KEY,organization_id uuid NOT NULL,routine_id uuid NOT NULL,actor_id uuid NOT NULL,source_revision text NOT NULL,evidence_refs jsonb NOT NULL,findings jsonb NOT NULL,recorded_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,routine_id,source_revision));ALTER TABLE bt_brief_observations ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_brief_observations FORCE ROW LEVEL SECURITY;CREATE POLICY brief_tenant ON bt_brief_observations USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);`;
/** Every read and persistence stage re-resolves current routine and source authority. */
export function createRoutineGuard({resolveAuthority,validateSources,assertRuntimeAllowed}){
 for(const fn of [resolveAuthority,validateSources,assertRuntimeAllowed])if(typeof fn!=='function')throw Error('Routine authority, source validation and containment adapters required');
 return async (ref,tx,{actorId,observation}={})=>{
  const gate=await assertRuntimeAllowed({organizationId:ref.organizationId,jobId:ref.routineId});if(gate===false||gate?.allowed===false)throw Error('Runtime contained');
  const routine=(await tx.query('SELECT * FROM bt_workspace_routines WHERE organization_id=$1 AND id=$2 AND enabled=true FOR SHARE',[ref.organizationId,ref.routineId])).rows[0];
  if(!routine||routine.mode!=='read-only'||actorId&&routine.actor_id!==actorId)throw Error('Read-only routine unavailable');
  if(observation&&Object.hasOwn(observation,'id')&&(!Number.isSafeInteger(observation.routine_revision)||observation.routine_revision!==routine.revision))throw Error('Routine observation context changed');
  const member=(await tx.query('SELECT role FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true FOR SHARE',[ref.organizationId,routine.actor_id])).rows[0];if(!member)throw Error('Routine membership revoked');
  const authority=await resolveAuthority({organizationId:ref.organizationId,actorId:routine.actor_id,routineId:routine.id},tx);if(authority?.allowed!==true)throw Error('Routine authority revoked');
  if(await validateSources({organizationId:ref.organizationId,routine,authority,observation},tx)!==true)throw Error('Routine source authority revoked');
  return {routine,authority};
 };
}
export function createBriefActivities({db,resolveAuthority,readSources,assertRuntimeAllowed,validateSources}){
 const database=transactionalDatabase(db),guard=createRoutineGuard({resolveAuthority,validateSources,assertRuntimeAllowed});
 const tenant=(org,fn)=>database.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);return fn(tx);});
 return {
 async observeAuthorized(ref){
  const initial=await tenant(ref.organizationId,tx=>guard(ref,tx));if(typeof readSources!=='function')return {evidenceRefs:[]};
  const observation=await readSources({organization_id:ref.organizationId,actor_id:initial.routine.actor_id,objective:initial.routine.objective,authority:initial.authority});
  return tenant(ref.organizationId,async tx=>{
   const {routine}=await guard(ref,tx,{actorId:initial.routine.actor_id,observation});if(routine.revision!==initial.routine.revision)throw Error('Routine changed during source read');
   if(!observation?.evidence_refs?.length)return {evidenceRefs:[]};
   if(typeof observation.source_revision!=='string'||!observation.source_revision||observation.source_revision.length>500||!Array.isArray(observation.evidence_refs)||observation.evidence_refs.length>100||observation.evidence_refs.some(e=>typeof e!=='string'||!e||e.length>256)||new Set(observation.evidence_refs).size!==observation.evidence_refs.length||!Array.isArray(observation.findings)||observation.findings.length>50)throw Error('Invalid source observation');
   const allowed=new Set(observation.evidence_refs);for(const f of observation.findings)if(typeof f.summary!=='string'||!f.summary.trim()||f.summary.length>4000||!Array.isArray(f.sources)||!f.sources.length||f.sources.some(s=>!allowed.has(s)))throw Error('Ungrounded routine finding');
   const row=(await tx.query('INSERT INTO bt_brief_observations(id,organization_id,routine_id,actor_id,source_revision,evidence_refs,findings,routine_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(organization_id,routine_id,source_revision,routine_revision) DO UPDATE SET source_revision=EXCLUDED.source_revision RETURNING *',[randomUUID(),ref.organizationId,routine.id,routine.actor_id,observation.source_revision,JSON.stringify(observation.evidence_refs),JSON.stringify(observation.findings),routine.revision])).rows[0];
   if(canonicalize(row.findings)!==canonicalize(observation.findings)||canonicalize(row.evidence_refs)!==canonicalize(observation.evidence_refs)||canonicalize(row.evidence_refs)!==canonicalize(observation.evidence_refs))throw Error('Source revision content conflict');return {observationRef:row.id,evidenceRefs:row.evidence_refs};
  });
 },
 async recordSourceFindings(ref){return tenant(ref.organizationId,async tx=>{
  const row=(await tx.query('SELECT * FROM bt_brief_observations WHERE organization_id=$1 AND routine_id=$2 AND id=$3 FOR UPDATE',[ref.organizationId,ref.routineId,ref.observationRef])).rows[0];if(!row)throw Error('Observation unavailable');
  await guard(ref,tx,{actorId:row.actor_id,observation:row});
  if(row.recorded_at)return {status:'recorded',observationRef:row.id,duplicate:true,count:row.findings.length};
  for(const finding of row.findings)await tx.query('INSERT INTO bt_workspace_insights(id,organization_id,actor_id,summary,sources) VALUES($1,$2,$3,$4,$5)',[randomUUID(),ref.organizationId,row.actor_id,finding.summary,JSON.stringify(finding.sources)]);
  if(row.findings.length)await tx.query("INSERT INTO bt_workspace_notifications(id,organization_id,actor_id,kind,content) VALUES($1,$2,$3,'morning-brief',$4)",[randomUUID(),ref.organizationId,row.actor_id,`${row.findings.length} source-backed findings are ready`]);
  await tx.query('UPDATE bt_brief_observations SET recorded_at=now() WHERE organization_id=$1 AND id=$2',[ref.organizationId,row.id]);return {status:'recorded',observationRef:row.id,count:row.findings.length};
 });}
 };
}
