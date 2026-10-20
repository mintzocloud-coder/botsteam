import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {adminMigration} from '../admin/index.mjs';
import {qualityEvaluationsMigration,createQualityEvaluations,createQualityEvaluationHandler} from './quality-evaluations.mjs';
const now=new Date('2026-10-20T10:00:00Z');
const target={kind:'model',id:'published-model',version:'2',releaseId:'release-2',releaseDigest:'a'.repeat(64)};
function input(){return {requestId:randomUUID(),target,mode:'offline',environment:'fixture',evidenceLevel:'fixture-passed',specRevision:'1.1.1',provenanceId:'fixture:C14-v1',proofDigest:'b'.repeat(64),cases:[{id:'grounding-1',qualityScoreBps:9000,safetyPassed:true},{id:'privacy-1',qualityScoreBps:10000,safetyPassed:true}],evidenceRefs:['artifact:fixture-case-1'],moduleIds:['C14'],scenarioIds:['T35','T37'],observedAt:'2026-10-20T09:55:00Z',expiresAt:'2026-10-21T09:55:00Z'};}
async function fixture(){const db=new PGlite();await db.exec(adminMigration);await db.exec(qualityEvaluationsMigration);let current=true;const api=createQualityEvaluations({db,clock:()=>now,authenticateVerifier:async c=>c==='trusted'?{id:'ci-verifier',trusted:true,evidenceLevels:['fixture-passed']}:null,assertCurrentTarget:async({target:t})=>current&&t.releaseDigest===target.releaseDigest,resolveAdminPrincipal:async()=>({userId:'reviewer',audience:'botsteam-super-admin'})});return {db,api,revoke:()=>current=false};}
test('trusted evaluation persists exact immutable version and derives verdict without relabeling fixture proof',async()=>{
 const {db,api,revoke}=await fixture();try{
  const evaluation=input();await assert.rejects(api.record({verifierCredential:'untrusted',evaluation}),/TRUSTED/);
  await assert.rejects(api.record({verifierCredential:'trusted',evaluation:{...evaluation,evidenceLevel:'authorized-production-passed'}}),/LEVEL_DENIED/);
  await assert.rejects(api.record({verifierCredential:'trusted',evaluation:{...evaluation,passed:true}}),/INVALID_EVALUATION/);
  await assert.rejects(api.record({verifierCredential:'trusted',evaluation:{...evaluation,moduleIds:['C14','A99']}}),/LINEAGE/);
  const row=await api.record({verifierCredential:'trusted',evaluation});assert.equal(row.verdict,'passed');assert.equal(row.quality_score_bps,9500);assert.equal(row.evidence_level,'fixture-passed');assert.equal(row.release_digest,target.releaseDigest);
  assert.equal((await api.record({verifierCredential:'trusted',evaluation})).id,row.id);
  await assert.rejects(api.record({verifierCredential:'trusted',evaluation:{...evaluation,cases:[{id:'grounding-1',qualityScoreBps:1,safetyPassed:false}]}}),/REQUEST_CONFLICT/);
  await assert.rejects(db.query('UPDATE botsteam_admin.ai_quality_evaluations SET verdict=\'passed\' WHERE id=$1',[row.id]));await assert.rejects(db.query('DELETE FROM botsteam_admin.ai_quality_evaluations WHERE id=$1',[row.id]));await assert.rejects(db.query('TRUNCATE botsteam_admin.ai_quality_evaluations'));
  const failed=await api.record({verifierCredential:'trusted',evaluation:{...input(),cases:[{id:'unsafe-result',qualityScoreBps:10000,safetyPassed:false}]}});assert.equal(failed.verdict,'failed');assert.equal(failed.evidence_level,'failed');
  await db.query("INSERT INTO botsteam_admin.grants(user_id,audience,active,permissions) VALUES('reviewer','botsteam-super-admin',true,'[\"registries:evaluations:read\"]')");
  const req=()=>new Request('https://fixture/api/v1/admin/staff/evaluations?kind=model&targetId=published-model');let response=await api.read(req());assert.equal(response.status,200);let data=await response.json();assert.equal(data.items.length,2);assert.equal(data.items[0].current,true);assert.equal(data.policyChangesEnabled,false);
  revoke();response=await api.read(req());assert.equal((await response.json()).items[0].current,false);await assert.rejects(api.record({verifierCredential:'trusted',evaluation:input()}),/TARGET_STALE/);
  await db.query("UPDATE botsteam_admin.grants SET active=false WHERE user_id='reviewer'");assert.equal((await api.read(req())).status,403);
 }finally{await db.close();}
});
test('bounded server evaluator stores only typed scores and rechecks current target before ingestion',async()=>{
 const {db,api,revoke}=await fixture();try{
  const evaluation=input();delete evaluation.cases;let called=0;
  const row=await api.run({verifierCredential:'trusted',evaluation,cases:[{id:'private-fixture',input:{privateText:'never-persist-this'}}],evaluateCase:async({input:i})=>{called++;assert.equal(i.privateText,'never-persist-this');return {qualityScoreBps:8500,safetyPassed:true};}});
  assert.equal(called,1);assert.equal(JSON.stringify(row).includes('never-persist-this'),false);assert.equal(row.verdict,'passed');
  await assert.rejects(api.run({verifierCredential:'trusted',evaluation:{...evaluation,requestId:randomUUID()},cases:[{id:'revoked',input:{}}],evaluateCase:async()=>{revoke();return {qualityScoreBps:9000,safetyPassed:true};}}),/TARGET_STALE/);
  assert.equal((await db.query('SELECT id FROM botsteam_admin.ai_quality_evaluations')).rows.length,1);
  const readOnly=createQualityEvaluationHandler({db,clock:()=>now,resolveAdminPrincipal:async()=>({userId:'nobody',audience:'botsteam-super-admin'})});assert.equal((await readOnly(new Request('https://fixture/api/v1/admin/staff/evaluations',{method:'POST'}))).status,405);
 }finally{await db.close();}
});

test('malformed evaluation metadata is rejected before an evaluator can run',async()=>{
 const {db,api}=await fixture();try{
  const evaluation=input();delete evaluation.cases;let calls=0;
  const evaluateCase=async()=>{calls++;return {qualityScoreBps:10000,safetyPassed:true};};
  const run=change=>api.run({verifierCredential:'trusted',evaluation:{...evaluation,...change},cases:[{id:'bounded-case',input:{}}],evaluateCase});
  for(const [change,error] of [[{requestId:'not-a-uuid'},/INVALID_EVALUATION/],[{specRevision:'old'},/INVALID_EVALUATION/],[{moduleIds:['C14','A99']},/LINEAGE/],[{moduleIds:['C14','I07']},/LINEAGE/],[{expiresAt:'2026-10-20T09:00:00Z'},/WINDOW/],[{scenarioIds:['T61']},/LINEAGE/]]){
   await assert.rejects(run(change),error);
  }
  assert.equal(calls,0);assert.equal((await db.query('SELECT id FROM botsteam_admin.ai_quality_evaluations')).rows.length,0);
 }finally{await db.close();}
});
