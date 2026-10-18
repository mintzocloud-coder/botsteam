import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDevelopmentRuntime} from '../../services/api/development.mjs';
import {migrateDomains} from '../../services/api/domain-runtime.mjs';
test('official customer auth reaches persisted domain handlers with tenant isolation', {timeout:60000},async()=>{
 const app=await createDevelopmentRuntime({baseURL:'http://localhost:4100',secret:'domain-fixture-secret-000000000000000000',fixtureAiStaff:true});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${app.server.address().port}`;
 try{
  await migrateDomains(app.db); // Restart-safe migration hashes.
  const signup=await fetch(url+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost:4100'},body:JSON.stringify({email:'domain@example.test',name:'Domain fixture',password:'fixture-password-123456'})});assert.equal(signup.status,200);
  const headers={'content-type':'application/json',origin:'http://localhost:4100',cookie:signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
  const call=(path,method='GET',body,extra={})=>fetch(url+'/api/v1/'+path,{method,headers:{...headers,...extra},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('organizations','POST',{name:'Domain business',timezone:'Asia/Kolkata'})).status,201);
  let r=await call('context','PUT',{revision:0,profile:{name:'Verified domain fixture'},goals:[],facts:[]});assert.equal(r.status,200,await r.clone().text());
  assert.equal((await (await call('context')).json()).data.profile.name,'Verified domain fixture');
  r=await call('threads','POST',{title:'Inventory review'});assert.equal(r.status,201,await r.clone().text());const thread=(await r.json()).data;
  r=await call('threads/'+thread.id+'/messages','POST',{revision:1,content:'Review the fixture inventory'},{'idempotency-key':'domain-message-001'});assert.equal(r.status,202,await r.clone().text());
  const message=(await r.json()).data;assert.equal(message.task.state,'queued');
  assert.equal((await (await call('threads/'+thread.id)).json()).data.messages.length,1);
  r=await call('catalog/products');assert.equal(r.status,200,await r.clone().text());
  r=await call('account/sessions');assert.equal(r.status,200,await r.clone().text());assert.ok((await r.json()).data.length);
  assert.equal((await call('context','PUT',{revision:1,profile:{name:'Denied'},goals:[],facts:[]},{origin:'https://untrusted.invalid'})).status,403);
  assert.equal((await call('context','GET',undefined,{'x-organization-id':crypto.randomUUID()})).status,401);
  await assert.rejects(app.db.query('UPDATE botsteam.memberships SET active=false'),/last active owner/);
  const member=(await app.db.query('SELECT organization_id,user_id FROM botsteam.memberships')).rows[0];
  await app.db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'owner',$3)",[crypto.randomUUID(),member.organization_id,crypto.randomUUID()]);
  await app.db.query('UPDATE botsteam.memberships SET active=false,revision=revision+1 WHERE user_id=$1',[member.user_id]);
  assert.equal((await call('context')).status,401);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
