import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {registryFields,blankRegistryForm,registryForm,registryDraft,transitionRegistry} from '../lib/admin-registry.js';
import {adminMigration,createAdminHandler,createEvidenceRegistry} from '../../../packages/admin/index.mjs';
const session=userId=>({userId,audience:'botsteam-super-admin',allowedActions:['*']});
test('typed registry drafts use real publication fields, vault references and exact schemas',()=>{
 const form={...blankRegistryForm('providers'),releaseId:'provider-v1',version:'1',providerId:'fixture',credentialVaultRef:'vault:providers/fixture@1',regions:'NA\nEU',dataRestrictions:'no-training',tenantIds:'org-a'};
 const body=registryDraft('providers',form);assert.deepEqual(body.regions,['NA','EU']);assert.deepEqual(body.tenantIds,['org-a']);assert.equal(body.credentialVaultRef,form.credentialVaultRef);assert.equal('evidence' in body,false);assert.throws(()=>registryDraft('providers',{...form,credentialVaultRef:'raw-key'}),/vault reference/);
 const restored=registryForm('providers',{id:body.id,body});assert.deepEqual(registryDraft('providers',restored),body);
 assert.throws(()=>registryForm('mcp',{id:'connector',body:{version:'1',hostedReadQuota:{approved:true}}}),/outside this editor/);
 const template=registryDraft('templates',{...blankRegistryForm('templates'),releaseId:'template-v1',version:'1',tools:'inventory.read',budget:'10',outputSchema:'staff-report-v1'});assert.equal(template.budget,10);assert.deepEqual(template.tools,['inventory.read']);assert.equal(registryFields('models').some(([key])=>key==='modelId'),true);
});
test('numeric tool bounds remain typed and unsupported nested values cannot be discarded',()=>{
 const form={...blankRegistryForm('tools'),releaseId:'tool-v1',version:'1',connectorId:'amazon',toolId:'listing.publish',scope:'catalog:write',operation:'marketplace.publish',schemaHash:'a'.repeat(64),policyReference:'policy:listing',policyVersion:'1',risk:'marketplace-write',intentSchemaVersion:'1',approvalTimeoutSeconds:'30',bounds:'max_items=1\nmax_price=100'};
 assert.deepEqual(registryDraft('tools',form).bounds,{max_items:1,max_price:100});assert.throws(()=>registryDraft('tools',{...form,bounds:'max_items=1\nmax_items=2'}),/Duplicate/);assert.throws(()=>registryDraft('tools',{...form,schemaHash:'unknown'}),/SHA-256/);
});
test('stale release and self review never send a transition write',async()=>{
 const row={id:'release',version:2,state:'review',created_by:'author'};let writes=0;const request=async(path,method)=>{if(method)writes++;return {data:{items:[{...row,version:3}]}};};
 await assert.rejects(transitionRegistry(request,{kind:'providers',row,action:'validate',session:session('author'),evidenceIds:'proof'}),/Independent/);
 await assert.rejects(transitionRegistry(request,{kind:'providers',row,action:'validate',session:session('reviewer'),evidenceIds:'proof'}),/changed/);assert.equal(writes,0);
});
test('actual SQL registry lifecycle requires independent current persisted proof',async()=>{
 const db=new PGlite();await db.exec(adminMigration);let actor='author',client;
 const database={query:(...args)=>db.query(...args),transaction:work=>db.transaction(async tx=>{client=tx;try{return await work(tx);}finally{client=undefined;}})};
 const evidence=createEvidenceRegistry({db,authenticateVerifier:async value=>value==='fixture-verifier'?{id:'independent-ci',trusted:true}:null});
 const handler=createAdminHandler({db:database,resolveAdminPrincipal:async()=>session(actor),verifyEvidence:input=>evidence.verify({...input,client})});
 const request=async(path,method='GET',body)=>{const r=await handler(new Request('https://fixture/api/v1/'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));const data=await r.json();if(!r.ok)throw Error(data.error);return {data};};
 const load=async()=> (await request('admin/registries/providers/provider-v1')).data.items[0];
 try{
  await db.query("INSERT INTO botsteam_admin.grants VALUES('author','botsteam-super-admin',true,'[\"*\"]'),('reviewer','botsteam-super-admin',true,'[\"*\"]')");
  const body=registryDraft('providers',{...blankRegistryForm('providers'),releaseId:'provider-v1',version:'1',providerId:'fixture',credentialVaultRef:'vault:fixture@1',regions:'NA'});
  await request('admin/registries/providers','POST',body);let row=await load();assert.equal(row.state,'draft');
  await transitionRegistry(request,{kind:'providers',row,action:'review',session:session(actor)});row=await load();assert.equal(row.state,'review');
  await assert.rejects(transitionRegistry(request,{kind:'providers',row,action:'validate',evidenceIds:'missing',session:session(actor)}),/Independent/);
  actor='reviewer';await assert.rejects(transitionRegistry(request,{kind:'providers',row,action:'validate',evidenceIds:'missing',session:session(actor)}),/not independently verified/);
  const proof=await evidence.record({verifierCredential:'fixture-verifier',kind:'providers',releaseId:body.id,release:body,proofDigest:'a'.repeat(64),passed:true,expiresAt:new Date(Date.now()+60000).toISOString()});
  await transitionRegistry(request,{kind:'providers',row,action:'validate',evidenceIds:proof.id,session:session(actor)});row=await load();assert.equal(row.state,'validated');
  await transitionRegistry(request,{kind:'providers',row,action:'publish',evidenceIds:proof.id,session:session(actor)});row=await load();assert.equal(row.state,'published');assert.equal(row.reviewer,'reviewer');
  await assert.rejects(request('admin/registries/providers/provider-v1','PUT',{version:'2',expectedVersion:row.version}),/immutable/);
  await transitionRegistry(request,{kind:'providers',row,action:'revoke',session:session(actor)});assert.equal((await load()).state,'revoked');
 }finally{await db.close();}
});
