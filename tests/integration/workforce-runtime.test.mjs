import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDevelopmentRuntime} from '../../services/api/development.mjs';
import {releaseDigest} from '../../packages/admin/controls.mjs';
test('shared runtime activates only independently verified staff under explicit tenant policy',{timeout:60000},async()=>{
 const origin='http://localhost:4100';
 const app=await createDevelopmentRuntime({baseURL:origin,secret:'workforce-customer-fixture-secret-00000000000',fixtureAiStaff:true,adminOptions:{secret:'workforce-admin-fixture-secret-111111111111',env:{}}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${app.server.address().port}`;
 try{
  const signup=await fetch(base+'/api/auth/sign-up/email',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'Workforce owner',email:'workforce@example.test',password:'Fixture-password-123456'})});assert.equal(signup.status,200);
  const headers={origin,'content-type':'application/json',cookie:signup.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')};
  const call=(path,body)=>fetch(base+'/api/v1/'+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('organizations',{name:'Workforce fixture',timezone:'Asia/Kolkata'})).status,201);
  const principal=(await(await call('session')).json()).data;
  assert.equal((await call('staff')).status,403);
  // Trusted publication fixtures exercise the composition; these are not live admin approvals.
  const policy={organizationId:principal.organization_id,capacityLimit:1,budgetLimit:20,allowedTools:['inventory.read'],maxDurationMs:60000};
  await app.admin.db.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by) VALUES('staff','policy','active',$1,'fixture-operator')",[JSON.stringify(policy)]);
  const template={version:'1',name:'Inventory reviewer',tools:['inventory.read'],budget:10,outputSchema:'inventory-summary-v1',evidence:[{id:'template-proof'}]};
  await app.admin.db.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES('registry:templates','inventory-reviewer','published',$1,'fixture-author','fixture-reviewer')",[JSON.stringify(template)]);
  await app.admin.db.query("INSERT INTO botsteam_admin.evidence(id,kind,release_id,release_digest,proof_digest,passed,verifier_id,expires_at) VALUES('template-proof','templates','inventory-reviewer',$1,$2,true,'fixture-independent-verifier',$3)",[releaseDigest(template),'a'.repeat(64),new Date(Date.now()+60000).toISOString()]);
  const catalog=await call('staff/templates');assert.equal(catalog.status,200,await catalog.clone().text());assert.equal((await catalog.json()).data[0].id,'inventory-reviewer');
  const activation=await call('staff/activate',{template_id:'inventory-reviewer',template_version:'1'});assert.equal(activation.status,201,await activation.clone().text());const specialist=(await activation.json()).data;
  const again=await call('staff/activate',{template_id:'inventory-reviewer',template_version:'1'});assert.equal((await again.json()).data.id,specialist.id);
  assert.equal((await call('staff/activate',{template_id:'unpublished',template_version:'1'})).status,403);
  assert.equal((await call('staff/'+specialist.id+'/retire',{})).status,200);
  assert.equal((await(await call('staff')).json()).data[0].state,'retired');
  await app.admin.db.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE section='registry:templates'");
  assert.equal((await call('staff/activate',{template_id:'inventory-reviewer',template_version:'1'})).status,403);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
