import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDevelopmentRuntime} from '../../services/api/development.mjs';
import {migrateDomains} from '../../services/api/domain-runtime.mjs';
test('host mounts durable billing requests and holds unconfigured streaming voice without provider effects',{timeout:60000},async()=>{
 const app=await createDevelopmentRuntime({baseURL:'http://localhost:4100',secret:'new-capabilities-fixture-secret-00000000000',fixtureAiStaff:true});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+app.server.address().port;
 try{
  await migrateDomains(app.db);
  const signup=await fetch(url+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost:4100'},body:JSON.stringify({email:'capabilities@example.test',name:'Capability fixture',password:'fixture-password-123456'})});assert.equal(signup.status,200);
  const headers={'content-type':'application/json',origin:'http://localhost:4100',cookie:signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
  const call=(path,method='GET',body)=>fetch(url+'/api/v1/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('organizations','POST',{name:'Capability fixture',timezone:'Asia/Kolkata'})).status,201);
  const principal=(await(await call('session')).json()).data;assert.equal(typeof principal.session_id,'string');assert.ok(principal.session_id.length>0);
  let response=await call('billing/change-requests');assert.equal(response.status,200,await response.clone().text());assert.deepEqual((await response.json()).data,[]);
  const id=randomUUID();
  await app.db.query("INSERT INTO botsteam.subscriptions(id,organization_id,price_id,quantity,processor_account,external_subscription_id,state,created_by) VALUES($1,$2,'staff-business-v1',1,'fixture',$4,'active',$3)",[id,principal.organization_id,principal.user_id,'fixture-'+id]);
  response=await call('billing/change-requests','POST',{requestId:randomUUID(),subscriptionId:id,expectedRevision:1,kind:'cancellation',reason:'Review end-of-period cancellation'});assert.equal(response.status,201,await response.clone().text());const result=(await response.json()).data;assert.equal(result.state,'awaiting-review');assert.equal(result.providerMutation,false);assert.equal(result.scheduled,false);
  const row=(await app.db.query('SELECT state,revision FROM botsteam.subscriptions WHERE id=$1',[id])).rows[0];assert.equal(row.state,'active');assert.equal(Number(row.revision),1);
  response=await call('voice/'+randomUUID()+'/stream','POST',{revision:1,microphone_consent:true});assert.equal(response.status,503);assert.equal((await response.json()).error.code,'VOICE_STREAM_UNAVAILABLE');
 }finally{await new Promise(resolve=>app.server.close(resolve));await app.close();}
});
