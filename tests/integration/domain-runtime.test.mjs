import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDevelopmentRuntime} from '../../services/api/development.mjs';
import {createCentralIntent} from '../../packages/control/index.mjs';
import {linkTaskIntent,createWorkerApprovalResolver} from '../../packages/control/worker-approvals.mjs';
import {migrateDomains} from '../../services/api/domain-runtime.mjs';
test('official customer auth reaches persisted domain handlers with tenant isolation', {timeout:60000},async()=>{
 const app=await createDevelopmentRuntime({baseURL:'http://localhost:4100',secret:'domain-fixture-secret-000000000000000000',fixtureAiStaff:true,oauthOptions:{resource:'http://localhost:4100/mcp',scopes:['inventory:read']},trustedWebOrigins:['http://localhost:3000']});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${app.server.address().port}`;
 try{
  assert.equal((await fetch(url+'/.well-known/oauth-authorization-server/api/auth')).status,200);
  await migrateDomains(app.db); // Restart-safe migration hashes.
  const signup=await fetch(url+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost:4100'},body:JSON.stringify({email:'domain@example.test',name:'Domain fixture',password:'fixture-password-123456'})});assert.equal(signup.status,200);
  const headers={'content-type':'application/json',origin:'http://localhost:3000',cookie:signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
  const call=(path,method='GET',body,extra={})=>fetch(url+'/api/v1/'+path,{method,headers:{...headers,...extra},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('organizations','POST',{name:'Domain business',timezone:'Asia/Kolkata'})).status,201);
  const invitedEmail='invited@example.test';const invitationResponse=await call('team','POST',{email:invitedEmail,role:'member'});assert.equal(invitationResponse.status,200);const invitation=(await invitationResponse.json()).data;
  const newSignup=await fetch(url+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost:4100'},body:JSON.stringify({email:invitedEmail,name:'Invited fixture',password:'fixture-password-123456'})});assert.equal(newSignup.status,200);const invited=(await newSignup.json()).user;
  const orgId=(await (await call('session')).json()).data.organization_id;const invitedHeaders={...headers,cookie:newSignup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),'x-organization-id':orgId};
  assert.equal((await fetch(url+'/api/v1/context',{headers:invitedHeaders})).status,401);
  const accept=()=>fetch(url+'/api/v1/team/invites/'+invitation.id,{method:'POST',headers:invitedHeaders,body:JSON.stringify({nonce:invitation.nonce})});
  assert.equal((await accept()).status,403); // No bypass for unverified email.
  await app.db.query('UPDATE identity."user" SET email_verified=true WHERE id=$1',[invited.id]); // Trusted verification fixture only.
  const accepted=await accept();assert.equal(accepted.status,200,await accepted.clone().text());
  assert.equal((await fetch(url+'/api/v1/context',{headers:invitedHeaders})).status,200);
  let r=await call('context','PUT',{revision:0,profile:{name:'Verified domain fixture'},goals:[],facts:[]});assert.equal(r.status,200,await r.clone().text());
  assert.equal((await (await call('context')).json()).data.profile.name,'Verified domain fixture');
  r=await call('threads','POST',{title:'Inventory review'});assert.equal(r.status,201,await r.clone().text());const thread=(await r.json()).data;
  r=await call('threads/'+thread.id+'/messages','POST',{revision:1,content:'Review the fixture inventory'},{'idempotency-key':'domain-message-001'});assert.equal(r.status,202,await r.clone().text());
  const message=(await r.json()).data;assert.equal(message.task.state,'queued');
  assert.equal((await (await call('threads/'+thread.id)).json()).data.messages.length,1);
  const principal=(await (await call('session')).json()).data;const slot=crypto.randomUUID();
  const frozen=await app.db.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[principal.organization_id]);
   await tx.query("INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,assigned,created_by) VALUES($1,$2,'fixture','fixture-seller','fixture-market',true,$3)",[slot,principal.organization_id,principal.user_id]);
   const result=await createCentralIntent(tx,principal,{operation:'marketplace.publish',policy_version:'fixture-1',digest_profile:'BT-APPROVAL-JCS-1',intent_schema_version:1,intent_id:crypto.randomUUID(),manifest_id:crypto.randomUUID(),tool_id:'fixture.publish',tool_version:'1',tool_input_schema_hash:'fixture-schema',connector_version:'1',tenant:principal.organization_id,target:{slotId:slot},sources:[],payload:{fixture:true},bounds:{max_items:1},expiry:new Date(Date.now()+60000).toISOString(),expected_provider_state:{fixture:true},manifest:[]});
   await linkTaskIntent(tx,{org:principal.organization_id,task:message.task.id,intent:result.intent_id});return result;
  });
  r=await call('approvals/'+frozen.intent_id+'/decision','POST',{decision:'approve',nonce:crypto.randomUUID(),digest:frozen.digest});assert.equal(r.status,200,await r.clone().text());const decision=(await r.json()).data;
  const wakeup=(await app.db.query('SELECT payload FROM botsteam.worker_approval_outbox')).rows[0].payload;assert.equal(wakeup.payload.taskRef,message.task.id);assert.equal(wakeup.payload.decisionRef,decision.decision_id);
  assert.equal((await createWorkerApprovalResolver(app.db)({organizationId:principal.organization_id,taskRef:message.task.id,actorId:principal.user_id,approvalRef:frozen.intent_id,decisionRef:decision.decision_id})).approved,true);

  r=await call('catalog/products');assert.equal(r.status,200,await r.clone().text());
  const leadInput={name:'Authorized source lead',email:'lead@example.test'};
  const sourceResponse=await call('sources','POST',{name:'Lead creation',kind:'manual',content:{input:leadInput}});assert.equal(sourceResponse.status,201);const leadSource=(await sourceResponse.json()).data;
  const leadResponse=await call('business/leads','POST',{sourceId:leadSource.id,input:leadInput});assert.equal(leadResponse.status,201,await leadResponse.clone().text());const lead=(await leadResponse.json()).data;assert.equal(lead.name,leadInput.name);
  const updateInput={expectedRevision:lead.revision,changes:{stage:'qualified',assignee:null,dueAt:null}};
  assert.equal((await call('business/leads/'+lead.id+'/update','POST',{sourceId:leadSource.id,input:updateInput})).status,403);
  const commandSource=(await(await call('sources','POST',{name:'Lead update',kind:'manual',content:{input:updateInput}})).json()).data;
  const edit=await call('business/leads/'+lead.id+'/update','POST',{sourceId:commandSource.id,input:updateInput});assert.equal(edit.status,201,await edit.clone().text());const changed=(await edit.json()).data;assert.equal(changed.stage,'qualified');assert.equal(changed.source.id,leadSource.id);
  assert.equal((await(await call('business/leads/'+lead.id)).json()).data.revision,2);

  r=await call('account/sessions');assert.equal(r.status,200,await r.clone().text());assert.ok((await r.json()).data.length);
  assert.equal((await call('context','PUT',{revision:1,profile:{name:'Denied'},goals:[],facts:[]},{origin:'https://untrusted.invalid'})).status,403);
  assert.equal((await call('context','GET',undefined,{'x-organization-id':crypto.randomUUID()})).status,401);
  await assert.rejects(app.db.query('UPDATE botsteam.memberships SET active=false'),/last active owner/);
  const member={organization_id:principal.organization_id,user_id:principal.user_id};
  await app.db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'owner',$3)",[crypto.randomUUID(),member.organization_id,crypto.randomUUID()]);
  await app.db.query('UPDATE botsteam.memberships SET active=false,revision=revision+1 WHERE user_id=$1',[member.user_id]);
  assert.equal((await call('context')).status,401);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
