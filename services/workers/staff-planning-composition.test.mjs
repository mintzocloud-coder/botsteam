import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {adminMigration} from '../../packages/admin/index.mjs';
import {releaseDigest} from '../../packages/admin/controls.mjs';
import {staffMigration} from '../../packages/ai/workspace.mjs';
import {briefMigration} from '../../packages/ai/brief.mjs';
import {taskMigration} from '../api/task-repository.mjs';
import {workforceMigration} from '../../packages/ai/staff-management.mjs';
import {createStaffPlanningComposition} from './staff-planning-composition.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',task='00000000-0000-4000-8000-000000000003',staff='00000000-0000-4000-8000-000000000004',source='00000000-0000-4000-8000-000000000005';
async function fixture(run){const db=new PGlite(),adminDb=new PGlite();try{
 await adminDb.exec(adminMigration);
 await db.exec('CREATE SCHEMA botsteam;CREATE TABLE botsteam.memberships(organization_id uuid,user_id uuid,role text,active boolean);CREATE TABLE botsteam.subscriptions(organization_id uuid,price_id text,quantity integer,state text);CREATE TABLE botsteam.source_grants(id uuid,organization_id uuid,revision integer,content_hash text,content jsonb);CREATE TABLE bt_tasks(id uuid,organization_id uuid,actor_id uuid,evidence_refs jsonb,state text,UNIQUE(organization_id,id));');
 await db.exec(workforceMigration);await db.exec(await readFile(new URL('../../packages/ai/003_workforce_dispatch.sql',import.meta.url),'utf8'));
 await db.query("INSERT INTO botsteam.memberships VALUES($1,$2,'owner',true)",[org,actor]);await db.query("INSERT INTO botsteam.subscriptions VALUES($1,'staff-business-v1',1,'active')",[org]);
 const content={facts:['Inventory is low']},contentHash=createHash('sha256').update(JSON.stringify(content)).digest('hex');
 await db.query('INSERT INTO botsteam.source_grants VALUES($1,$2,1,$3,$4)',[source,org,contentHash,JSON.stringify(content)]);
 await db.query("INSERT INTO bt_tasks VALUES($1,$2,$3,$4,'running')",[task,org,actor,JSON.stringify([source])]);await db.query("INSERT INTO bt_workforce_staff(id,organization_id,actor_id,template_id,template_version,tools,budget,state) VALUES($1,$2,$3,'inspect','1','[\"read\"]',5,'active')",[staff,org,actor]);
 await adminDb.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by) VALUES('staff','tenant','active',$1,'author')",[JSON.stringify({organizationId:org,capacityLimit:2,budgetLimit:10,allowedTools:['read'],maxDurationMs:60000})]);
 async function publish(id,body){body={...body,version:'1',tenantIds:[org],evidence:[{id:'proof-'+id}]};await adminDb.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES('registry:templates',$1,'published',$2,'author','reviewer')",[id,JSON.stringify(body)]);await adminDb.query('INSERT INTO botsteam_admin.evidence(id,kind,release_id,release_digest,proof_digest,passed,verifier_id,expires_at) VALUES($1,\'templates\',$2,$3,$4,true,\'independent\',$5)',['proof-'+id,id,releaseDigest(body),'a'.repeat(64),new Date(Date.now()+600000).toISOString()]);}
 await publish('inspect',{tools:['read'],budget:5,outputSchema:'report'});await publish('policy',{purpose:'staff-planning-policy',approved:true,actorId:actor,taskRef:task,budgetLimit:3,maxDurationMs:60000,allowedTools:['read'],sourceRefs:[{id:source,revision:1,contentHash}]});
 const contract={objective:'Inspect inventory',templateVersion:'1',outputSchema:'report',tools:['read'],evidenceRefs:[source],budget:2,deadline:Date.now()+30000};
 await run({db,adminDb,contract,ref:{organizationId:org,taskRef:task},content,publish,contentHash});
 }finally{await db.close();await adminDb.close();}}
test('SQL composition uses persisted actor, billing, reviewed policy and real source context',()=>fixture(async({db,adminDb,contract,ref,content})=>{
 const c=createStaffPlanningComposition({db,adminDb,proposeDelegations:async input=>{assert.deepEqual(input.context.sources[0].content,content);assert.equal(input.context.budgetLimit,3);return [{staffId:staff,contract}];}});
 assert.equal((await c.planTask(ref)).state,'delegated');assert.equal((await c.planTask(ref)).replayed,true);assert.equal((await db.query('SELECT count(*) FROM bt_workforce_dispatch_outbox')).rows[0].count,1);
}));
for(const revoke of ['source','publication','entitlement','membership','proof'])test(`current ${revoke} revocation during provider call prevents dispatch`,()=>fixture(async({db,adminDb,contract,ref})=>{
 const c=createStaffPlanningComposition({db,adminDb,proposeDelegations:async()=>{
  if(revoke==='source')await db.query('UPDATE botsteam.source_grants SET revision=2');
  if(revoke==='publication')await adminDb.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE id='policy'");
  if(revoke==='entitlement')await db.query("UPDATE botsteam.subscriptions SET state='suspended'");
  if(revoke==='membership')await db.query('UPDATE botsteam.memberships SET active=false');
  if(revoke==='proof')await adminDb.query("UPDATE botsteam_admin.evidence SET expires_at=now()-interval '1 second' WHERE release_id='policy'");
  return [{staffId:staff,contract}];}});
 await assert.rejects(c.planTask(ref));assert.equal((await db.query('SELECT count(*) FROM bt_workforce_delegations')).rows[0].count,0);
}));
test('approved policy budget bounds contract and absent publication holds before provider',()=>fixture(async({db,adminDb,contract,ref})=>{
 let calls=0;const c=createStaffPlanningComposition({db,adminDb,proposeDelegations:async()=>{calls++;return [{staffId:staff,contract:{...contract,budget:4}}];}});
 await assert.rejects(c.planTask(ref));assert.equal(calls,1);await adminDb.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE id='policy'");await assert.rejects(c.planTask(ref));assert.equal(calls,1);
}));

test('composed routine reads SQL source context and persists only review drafts; revoked grants block replay',()=>fixture(async({db,adminDb,publish,contentHash,content})=>{
 await db.exec('DROP TABLE bt_tasks CASCADE');await db.exec(taskMigration);await db.exec(staffMigration);await db.exec(briefMigration);await db.exec(await readFile(new URL('../../packages/ai/routine-observation-context.sql',import.meta.url),'utf8'));
 const routine='00000000-0000-4000-8000-000000000006';
 await db.query("INSERT INTO bt_workspace_routines(id,organization_id,actor_id,name,objective,schedule,time_zone) VALUES($1,$2,$3,'Inventory','Inspect inventory','0 9 * * *','UTC')",[routine,org,actor]);
 await publish('routine-policy',{purpose:'staff-planning-policy',approved:true,actorId:actor,routineId:routine,routineRevision:1,budgetLimit:3,maxDurationMs:60000,allowedTools:['read'],draftProposals:true,sourceRefs:[{id:source,revision:1,contentHash}]});
 const c=createStaffPlanningComposition({db,adminDb,observeSources:async input=>{assert.deepEqual(input.sources[0].content,content);await db.query('SELECT 1');return {source_revision:'v1',evidence_refs:[source],findings:[{summary:'Inventory requires review',sources:[source]}]};}});
 const ref={organizationId:org,routineId:routine},observation=await c.routineActivities.observeAuthorized(ref),full={...ref,observationRef:observation.observationRef};
 const recorded=await c.routineActivities.recordSourceFindings(full);assert.equal(recorded.proposals.length,1);assert.equal(recorded.proposalMode,'draft');
 const command=(await db.query('SELECT payload FROM bt_task_commands')).rows[0].payload;assert.equal(command.external_writes_allowed,false);assert.equal(command.requires_review,true);assert.equal(command.draft_only,true);
 assert.equal((await c.routineActivities.recordSourceFindings(full)).proposals[0].taskRef,recorded.proposals[0].taskRef);
 await db.query('UPDATE bt_workspace_routines SET revision=2');await assert.rejects(c.routineActivities.observeAuthorized(ref));await db.query('UPDATE bt_workspace_routines SET revision=1');
 await db.query('DELETE FROM botsteam.source_grants');await assert.rejects(c.routineActivities.recordSourceFindings(full));assert.equal((await db.query('SELECT count(*) FROM bt_tasks')).rows[0].count,1);
}));
