import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createWorkerService} from './runtime.mjs';
import {adminMigration} from '../../packages/admin/index.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',task='00000000-0000-4000-8000-000000000003',routine='00000000-0000-4000-8000-000000000004';
test('worker explicit staff planning options register SQL-held task and routine activities without provider defaults',async()=>{
 const db=new PGlite(),adminDb=new PGlite();try{
  await adminDb.exec(adminMigration);
  await db.exec(`CREATE SCHEMA botsteam;
   CREATE TABLE botsteam.memberships(organization_id uuid,user_id uuid,role text,active boolean);
   CREATE TABLE botsteam.subscriptions(organization_id uuid,price_id text,quantity integer,state text);
   CREATE TABLE bt_tasks(id uuid,organization_id uuid,actor_id uuid,evidence_refs jsonb,state text);
   CREATE TABLE bt_workforce_locks(organization_id uuid PRIMARY KEY);
   CREATE TABLE bt_workspace_routines(id uuid,organization_id uuid,actor_id uuid,enabled boolean,mode text,revision integer);
  `);
  await db.query("INSERT INTO botsteam.memberships VALUES($1,$2,'owner',true)",[org,actor]);
  await db.query("INSERT INTO botsteam.subscriptions VALUES($1,'staff-business-v1',1,'active')",[org]);
  await db.query("INSERT INTO bt_tasks VALUES($1,$2,$3,'[\"source\"]','running')",[task,org,actor]);
  await db.query("INSERT INTO bt_workspace_routines VALUES($1,$2,$3,true,'read-only',1)",[routine,org,actor]);
  let providers=0;
  const service=createWorkerService({db,staffPlanningOptions:{adminDb,proposeDelegations:async()=>{providers++;},observeSources:async()=>{providers++;}}});
  assert.equal(typeof service.activities.planStaffTask,'function');
  await assert.rejects(service.activities.planStaffTask({organizationId:org,taskRef:task}),/principal unavailable/);
  await assert.rejects(service.activities.observeAuthorized({organizationId:org,routineId:routine}),/authority revoked/);
  assert.equal(providers,0);
  const noProvider=createWorkerService({db,staffPlanningOptions:{adminDb}});
  await assert.rejects(noProvider.activities.planStaffTask({organizationId:org,taskRef:task}),/principal unavailable/);
  const ordinary=createWorkerService({db});assert.equal(ordinary.activities.planStaffTask,undefined);
  await assert.rejects(ordinary.activities.observeAuthorized({organizationId:org,routineId:routine}),/adapter unavailable/);
 }finally{await db.close();await adminDb.close();}
});
test('staff planning cannot silently mix with alternate routine authority adapters',()=>{
 const db={transaction:async work=>work({query:async()=>({rows:[]})})};
 for(const options of [{routineOptions:{}},{observeAuthorized:async()=>{}},{recordSourceFindings:async()=>{}}])assert.throws(()=>createWorkerService({db,staffPlanningOptions:{adminDb:{query:async()=>({rows:[]})}},...options}),/conflicts/);
 for(const staffPlanningOptions of [null,false,[],'posted-options'])assert.throws(()=>createWorkerService({db,staffPlanningOptions}),/server-owned object/);
});
