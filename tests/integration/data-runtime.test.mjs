import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {createDevelopmentRuntime} from '../../services/api/development.mjs';
test('authenticated personal export returns verified one-use bytes and leaves deletion held',{timeout:60000},async()=>{
 let failPut=false;
 const objects=new Map(),origin='http://localhost:4100';
 const app=await createDevelopmentRuntime({baseURL:origin,secret:'personal-export-fixture-secret-00000000000',dataControlOptions:{encryptionKey:randomBytes(32),objectStore:{put:async(k,v)=>{objects.set(k,Buffer.from(v));if(failPut)throw Error('private fixture storage failure');},get:async k=>objects.get(k)}}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${app.server.address().port}`;
 try{
  const signup=await fetch(base+'/api/auth/sign-up/email',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'Export fixture',email:'export@example.test',password:'Fixture-password-123456'})});assert.equal(signup.status,200);
  const headers={origin,'content-type':'application/json',cookie:signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
  const call=(path,body)=>fetch(base+'/api/v1/'+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('organizations',{name:'Export fixture organization',timezone:'Asia/Kolkata'})).status,201);
  const principal=(await(await call('session')).json()).data;assert.deepEqual(principal.product_rights,[]);
  const thread=crypto.randomUUID();await app.db.query('INSERT INTO bt_workspace_threads(id,organization_id,actor_id,title) VALUES($1,$2,$3,$4)',[thread,principal.organization_id,principal.user_id,'Personal fixture thread']);
  await app.db.query("INSERT INTO bt_workspace_messages(id,organization_id,actor_id,thread_id,role,content) VALUES($1,$2,$3,$4,'user',$5)",[crypto.randomUUID(),principal.organization_id,principal.user_id,thread,'Private fixture message']);
  const request=(await(await call('account/data-requests',{kind:'export'})).json()).data;
  const path='account/data-requests/'+request.id+'/materialize';
  assert.equal((await call(path,{consent:false})).status,422);assert.equal(objects.size,0);
  const materialized=await call(path,{consent:true});assert.equal(materialized.status,200,await materialized.clone().text());const artifact=(await materialized.json()).data;assert.equal(artifact.status,'export_ready');
  assert.equal(objects.size,1);assert.equal([...objects.values()][0].includes(Buffer.from('Private fixture message')),false);
  const result=await call('account/exports/'+artifact.id+'/download',{token:artifact.download_token});assert.equal(result.status,200,await result.clone().text());const document=(await result.json()).data;const bytes=Buffer.from(document.content_base64,'base64');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),artifact.sha256);assert.equal(JSON.parse(bytes).data.messages[0].content,'Private fixture message');
  assert.equal((await call('account/exports/'+artifact.id+'/download',{token:artifact.download_token})).status,404);
  const failedRequest=(await(await call('account/data-requests',{kind:'export'})).json()).data;failPut=true;
  const failed=await call('account/data-requests/'+failedRequest.id+'/materialize',{consent:true});assert.equal(failed.status,500);assert.equal((await failed.text()).includes('private fixture storage failure'),false);
  const reserved=(await app.db.query('SELECT materialization_status,object_key,cleanup_status FROM botsteam.personal_data_artifacts WHERE request_id=$1',[failedRequest.id])).rows[0];assert.equal(reserved.materialization_status,'preparing');assert.equal(reserved.cleanup_status,'active');assert.equal(objects.has(reserved.object_key),true);
  assert.equal((await app.db.query('SELECT body FROM botsteam.platform_records WHERE id=$1',[failedRequest.id])).rows[0].body.status,'export_preparing');
  const deletion=(await(await call('account/data-requests',{kind:'delete',confirmation:'REQUEST ACCOUNT DELETION'})).json()).data;
  const held=await call('account/data-requests/'+deletion.id+'/materialize',{consent:true});assert.equal(held.status,200);const state=(await held.json()).data;assert.equal(state.status,'held_for_review');assert.equal(state.external_account_purge,false);
  assert.equal((await app.db.query('SELECT count(*)::integer AS count FROM bt_workspace_messages')).rows[0].count,1);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
