import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {taskMigration,PostgresTaskRepository} from '../../services/api/task-repository.mjs';
import {createOutcomeFeedbackHandler,outcomeFeedbackMigration} from './outcome-feedback.mjs';
test('feedback binds exact verified task and current evidence without changing authority or business outcome',async()=>{
 const db=new PGlite(),org=randomUUID(),actor=randomUUID(),other=randomUUID(),p={organization_id:org,user_id:actor};
 try{
  await db.exec("CREATE SCHEMA botsteam;CREATE TABLE botsteam.memberships(organization_id uuid,user_id uuid,role text,active boolean);CREATE TABLE botsteam.subscriptions(organization_id uuid,price_id text,quantity integer,state text);CREATE TABLE botsteam.source_grants(id uuid,organization_id uuid,revision integer,content_hash text,content jsonb,created_by uuid);CREATE TABLE bt_workspace_messages(id uuid,organization_id uuid,actor_id uuid,role text,task_id uuid,revision integer,content text,sources jsonb);CREATE FUNCTION botsteam.reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable';END $$;");
  await db.exec(taskMigration);await db.exec(outcomeFeedbackMigration);
  await db.query("INSERT INTO botsteam.memberships VALUES($1,$2,'owner',true)",[org,actor]);await db.query("INSERT INTO botsteam.subscriptions VALUES($1,'staff-business-v1',1,'active')",[org]);
  const repository=new PostgresTaskRepository(db),command={command_id:randomUUID(),correlation_id:randomUUID(),idempotency_key:randomUUID(),payload:{objective:'Analyze a confirmed source',draft_only:true}};
  const task=await repository.accept(p,command),source=randomUUID(),message=randomUUID();
  await db.query('INSERT INTO botsteam.source_grants VALUES($1,$2,1,$3,$4,$5)',[source,org,'a'.repeat(64),JSON.stringify({units:5}),actor]);
  await db.query("INSERT INTO bt_workspace_messages VALUES($1,$2,$3,'assistant',$4,1,'Five units were reported.',$5)",[message,org,actor,task.id,JSON.stringify(['source:'+source])]);
  let principal=p;const handler=createOutcomeFeedbackHandler({db,resolvePrincipal:async()=>principal});
  const body={requestId:randomUUID(),taskId:task.id,expectedRevision:1,rating:4,useful:true,correction:'Use a newer source next time.'};
  const call=async(method='POST',value=body)=>{const r=await handler(new Request('https://fixture/api/v1/outcome-feedback'+(method==='GET'?'/'+task.id:''),{method,...(method==='POST'?{headers:{'content-type':'application/json'},body:JSON.stringify(value)}:{})}));return {status:r.status,...await r.json()};};
  assert.equal((await call()).status,409);
  const oversized=await handler(new Request('https://fixture/api/v1/outcome-feedback',{method:'POST',headers:{'content-type':'application/json'},body:' '.repeat(8193)}));assert.equal(oversized.status,413);
  await repository.project(p,task.id,1,{state:'running'});await repository.project(p,task.id,2,{state:'verifying'});await repository.project(p,task.id,3,{state:'completed-verified',evidence_refs:['workspace-message:'+task.id],result:{kind:'chief-response',external_effect:false}});
  body.expectedRevision=4;
  const created=await call();assert.equal(created.status,201);assert.equal(created.data.classification,'user-reported-on-verified-task');assert.equal(created.data.businessOutcomeVerified,false);assert.equal(created.data.policyChanged,false);
  assert.equal((await call()).data.duplicate,true);assert.equal((await call('POST',{...body,rating:1})).status,409);assert.equal((await call('GET')).data.length,1);
  assert.equal((await call('POST',{...body,requestId:randomUUID(),expectedRevision:3})).status,409);
  assert.equal((await call('POST',{...body,requestId:randomUUID(),policy:'elevate'})).status,422);
  principal={...p,user_id:other};await db.query("INSERT INTO botsteam.memberships VALUES($1,$2,'owner',true)",[org,other]);assert.equal((await call('GET')).status,404);principal={organization_id:other,user_id:actor};assert.equal((await call('GET')).status,403);principal=p;
  await db.query('UPDATE botsteam.source_grants SET revision=2 WHERE id=$1',[source]);assert.equal((await call('GET')).data.length,0);assert.equal((await call()).status,409);
  await db.query('DELETE FROM botsteam.source_grants WHERE id=$1',[source]);assert.equal((await call('GET')).status,409);
  await db.query('UPDATE botsteam.memberships SET active=false WHERE user_id=$1',[actor]);assert.equal((await call()).status,403);await db.query('UPDATE botsteam.memberships SET active=true WHERE user_id=$1',[actor]);
  await db.query("UPDATE botsteam.subscriptions SET state='suspended'");assert.equal((await call()).status,403);
  await assert.rejects(db.query('UPDATE bt_outcome_feedback SET rating=1'));await assert.rejects(db.query('DELETE FROM bt_outcome_feedback'));
  const current=await repository.get(p,task.id);assert.equal(current.revision,4);assert.equal(current.state,'completed-verified');assert.equal((await db.query('SELECT count(*)::int AS n FROM bt_outcome_feedback')).rows[0].n,1);
 }finally{await db.close();}
});
test('unknown provider evidence requires exact current trusted proof and expires on retrieval',async()=>{
 const db=new PGlite(),org=randomUUID(),actor=randomUUID(),p={organization_id:org,user_id:actor};let now=new Date('2026-10-20T12:00:00Z');
 try{
  await db.exec("CREATE SCHEMA botsteam;CREATE TABLE botsteam.memberships(organization_id uuid,user_id uuid,role text,active boolean);CREATE TABLE botsteam.subscriptions(organization_id uuid,price_id text,quantity integer,state text);CREATE FUNCTION botsteam.reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable';END $$;");
  await db.exec(taskMigration);await db.exec(outcomeFeedbackMigration);await db.query("INSERT INTO botsteam.memberships VALUES($1,$2,'owner',true)",[org,actor]);await db.query("INSERT INTO botsteam.subscriptions VALUES($1,'staff-business-v1',1,'active')",[org]);
  const repository=new PostgresTaskRepository(db),task=await repository.accept(p,{command_id:randomUUID(),correlation_id:randomUUID(),idempotency_key:randomUUID(),payload:{objective:'Read authorized provider observation',draft_only:true}});
  await repository.project(p,task.id,1,{state:'running'});await repository.project(p,task.id,2,{state:'verifying'});await repository.project(p,task.id,3,{state:'completed-verified',evidence_refs:['provider-observation:fixture-proof']});
  const {createOutcomeFeedbackService}=await import('./outcome-feedback.mjs'),body={requestId:randomUUID(),taskId:task.id,expectedRevision:4,rating:5,useful:true};
  await assert.rejects(createOutcomeFeedbackService({db}).submit(p,body),/CURRENT_OUTCOME_EVIDENCE_REQUIRED/);
  const service=createOutcomeFeedbackService({db,clock:()=>now,resolveEvidence:async({reference,principal,task:current})=>{assert.equal(principal.organization_id,org);assert.equal(current.id,task.id);return {verified:true,reference,version:'1',digest:'b'.repeat(64),observedAt:'2026-10-20T11:59:00Z',expiresAt:'2026-10-20T12:01:00Z'};}});
  assert.equal((await service.submit(p,body)).duplicate,false);assert.equal((await service.list(p,task.id)).length,1);now=new Date('2026-10-20T12:02:00Z');await assert.rejects(service.list(p,task.id),/CURRENT_OUTCOME_EVIDENCE_REQUIRED/);
 }finally{await db.close();}
});
