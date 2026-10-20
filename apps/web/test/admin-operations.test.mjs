import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
import {operationDraft,operationAction} from '../lib/admin-operations.js';
import {createAdminHandler,adminMigration,createEvidenceRegistry,createRuntimeControls} from '../../../packages/admin/index.mjs';
const identity=userId=>({userId,audience:'botsteam-super-admin',allowedActions:['*'],mfaFresh:true});
test('operation draft requires exact explicit scope and bounded reason',()=>{assert.deepEqual(operationDraft({title:'  Pause backlog ',scope:'tenant:org-a',reason:' Investigate queue '}),{title:'Pause backlog',scope:'tenant:org-a',reason:'Investigate queue'});for(const scope of ['', 'tenant:', 'production:anything', 'tenant:org/a'])assert.throws(()=>operationDraft({title:'Pause',scope,reason:'Inspect'}));});
test('runtime actions re-read session and version without changing immutable reviewed scope',async()=>{
 const row={id:'operation',state:'contained',version:2,created_by:'author',body:{scope:'tenant:org-a'}};let writes=[];
 const request=async(path,method,body)=>{if(method){writes.push({path,body});return {data:{state:'active'}};}return {data:path==='admin/session'?identity('reviewer'):{items:[row]}};};
 await operationAction(request,{row,action:'resume',reason:'Recovered',evidenceIds:'proof-id',confirmed:true});assert.deepEqual(writes[0].body,{expectedVersion:2,scope:'tenant:org-a',reason:'Recovered',evidence:[{id:'proof-id'}]});assert.equal(writes[0].path,'admin/operations/operation/resume');
 await assert.rejects(operationAction(request,{row,action:'resume',reason:'Recovered',evidenceIds:'proof-id'}),/confirm/);
 const changed=async path=>({data:path==='admin/session'?identity('reviewer'):{items:[{...row,version:3}]}});await assert.rejects(operationAction(changed,{row,action:'resume',reason:'Recovered',evidenceIds:'proof-id',confirmed:true}),/changed/);assert.equal(writes.length,1);
 const self=async()=>({data:identity('author')});await assert.rejects(operationAction(self,{row,action:'resume',reason:'Recovered',evidenceIds:'proof-id',confirmed:true}),/Independent/);
});
test('actual admin operation contract applies containment then requires independent recovery evidence',async()=>{
 const db=new PGlite();await db.exec(adminMigration);let actor='author',client;const database={query:(...args)=>db.query(...args),transaction:work=>db.transaction(async tx=>{client=tx;try{return await work(tx);}finally{client=undefined;}})};
 const registry=createEvidenceRegistry({db,authenticateVerifier:async()=>({id:'trusted-ci',trusted:true})});
 const handler=createAdminHandler({db:database,resolveAdminPrincipal:async()=>identity(actor),runtimeControl:createRuntimeControls(),verifyEvidence:input=>registry.verify({...input,client}),operationsLookup:async()=>[{organization_id:'org-a',queued_task_count:2,pending_task_event_count:2,oldest_pending_task_event_at:null}]});
 const request=async(path,method='GET',body)=>{const response=await handler(new Request('https://fixture/api/v1/'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));const data=await response.json();if(!response.ok)throw Error(data.error);return {data};};const load=async()=> (await request('admin/operations/operation-a')).data.items[0];
 try{
  await db.query("INSERT INTO botsteam_admin.grants VALUES('author','botsteam-super-admin',true,'[\"*\"]'),('reviewer','botsteam-super-admin',true,'[\"*\"]')");
  await request('admin/operations','POST',{id:'operation-a',...operationDraft({title:'Pause scoped queue',scope:'tenant:org-a',reason:'Inspect evidence'})});
  assert.equal((await db.query('SELECT count(*)::integer AS count FROM botsteam_admin.kill_switches')).rows[0].count,0);let row=await load();assert.equal(row.state,'queued');
  await operationAction(request,{row,action:'contain',reason:'Pause dispatch for review',confirmed:true});row=await load();assert.equal(row.state,'contained');assert.equal((await db.query("SELECT contained FROM botsteam_admin.kill_switches WHERE scope='tenant:org-a'")).rows[0].contained,true);
  await assert.rejects(operationAction(request,{row,action:'resume',reason:'Review recovery',evidenceIds:'missing',confirmed:true}),/Independent/);
  actor='reviewer';await assert.rejects(operationAction(request,{row,action:'resume',reason:'Review recovery',evidenceIds:'missing',confirmed:true}),/not verified/);
  const proof=await registry.record({verifierCredential:'trusted',kind:'operations',releaseId:row.id,release:row.body,proofDigest:'a'.repeat(64),passed:true,expiresAt:new Date(Date.now()+60000).toISOString()});
  await operationAction(request,{row,action:'resume',reason:'Independent recovery proof reviewed',evidenceIds:proof.id,confirmed:true});row=await load();assert.equal(row.state,'active');assert.equal((await db.query("SELECT contained FROM botsteam_admin.kill_switches WHERE scope='tenant:org-a'")).rows[0].contained,false);
  const listed=(await request('admin/operations')).data;assert.equal(listed.queues[0].pending_task_event_count,2);assert.ok((await db.query('SELECT action FROM botsteam_admin.audit')).rows.some(r=>r.action==='resume'));
 }finally{await db.close();}
});
