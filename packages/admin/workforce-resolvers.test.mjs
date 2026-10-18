import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {adminMigration} from './index.mjs';
import {createEvidenceRegistry} from './controls.mjs';
import {createWorkforceResolvers} from './workforce-resolvers.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',taskId='00000000-0000-4000-8000-000000000003';
const p={organization_id:org,user_id:actor,product_rights:['ai-staff']};
const body={organizationId:org,capacityLimit:2,budgetLimit:10,allowedTools:['catalog.read'],maxDurationMs:60000};
async function fixture(run){const admin=new PGlite(),db=new PGlite();try{await admin.exec(adminMigration);await db.exec('CREATE SCHEMA botsteam;CREATE TABLE botsteam.memberships(organization_id uuid,user_id uuid,role text,active boolean);CREATE TABLE bt_tasks(id uuid,organization_id uuid,actor_id uuid,evidence_refs jsonb,state text);');await db.query('INSERT INTO botsteam.memberships VALUES($1,$2,$3,true)',[org,actor,'owner']);await db.query("INSERT INTO bt_tasks VALUES($1,$2,$3,$4,'queued')",[taskId,org,actor,JSON.stringify(['source:verified'])]);await admin.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by) VALUES('staff','tenant-policy','active',$1,'operator')",[JSON.stringify(body)]);await run({admin,db,resolver:createWorkforceResolvers({adminDb:admin})});}finally{await db.close();await admin.close();}}
test('policy requires fresh owner/admin entitlement and one explicit active tenant policy',()=>fixture(async({admin,db,resolver:r})=>{
 await db.transaction(async tx=>{assert.equal((await r.resolvePolicy(p,tx)).capacityLimit,2);assert.equal(await r.resolvePolicy({...p,product_rights:[]},tx),null);});
 await db.query("UPDATE botsteam.memberships SET role='member'");await db.transaction(async tx=>assert.equal(await r.resolvePolicy(p,tx),null));await db.query("UPDATE botsteam.memberships SET role='admin'");
 await admin.query("UPDATE botsteam_admin.resources SET body=body-'maxDurationMs' WHERE section='staff'");await db.transaction(async tx=>assert.equal(await r.resolvePolicy(p,tx),null));
}));
test('published templates require untampered independent unexpired SQL verification',()=>fixture(async({admin,db,resolver:r})=>{
 const b={version:'1',tools:['catalog.read'],budget:3,outputSchema:'catalog-report/v1',tenantIds:[org],credential:'secret-not-returned'};
 const e=await createEvidenceRegistry({db:admin,authenticateVerifier:async()=>({id:'ci',trusted:true})}).record({kind:'templates',releaseId:'catalog',release:b,proofDigest:'a'.repeat(64),passed:true,expiresAt:new Date(Date.now()+60000).toISOString()});
 await admin.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES('registry:templates','catalog','published',$1,'author','reviewer')",[JSON.stringify({...b,evidence:[e]})]);
 await db.transaction(async tx=>{const templates=await r.resolveRegistry(p,tx);assert.equal(templates.length,1);assert.equal(templates[0].outputSchema,'catalog-report/v1');assert.equal(JSON.stringify(templates).includes('secret-not-returned'),false);});
 await admin.query("UPDATE botsteam_admin.resources SET body=jsonb_set(body,'{budget}','99') WHERE section='registry:templates'");await db.transaction(async tx=>assert.deepEqual(await r.resolveRegistry(p,tx),[]));
}));
test('contract validates persisted actor task evidence and explicit deadline bounds',()=>fixture(async({db,resolver:r})=>{
 const c={objective:'Inspect',templateVersion:'1',outputSchema:'catalog-report/v1',tools:['catalog.read'],evidenceRefs:['source:verified'],budget:2,deadline:Date.now()+30000};
 const staff={organization_id:org,actor_id:actor,state:'active',tools:['catalog.read'],budget:3},template={published:true,version:'1',outputSchema:'catalog-report/v1',tools:['catalog.read'],budget:3};
 await db.transaction(async tx=>{const context={principal:p,task:{id:taskId,evidence_refs:['source:forged']},staff,template,policy:await r.resolvePolicy(p,tx),tx};assert.equal(await r.validateContract(c,context),true);for(const invalid of [{deadline:Date.now()+120000},{evidenceRefs:['source:forged']},{tools:['catalog.write']},{extra:'authority'}])assert.equal(await r.validateContract({...c,...invalid},context),false);});
 await db.query("UPDATE bt_tasks SET actor_id=$1",['00000000-0000-4000-8000-000000000009']);await db.transaction(async tx=>assert.equal(await r.validateContract(c,{principal:p,task:{id:taskId},staff,template,policy:body,tx}),false));
}));
