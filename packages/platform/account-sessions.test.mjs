import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createPlatformHandler,createAccountSessionHandler,platformMigration} from './index.mjs';
const org='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
test('session APIs run outside platform transactions and retain principal and token scope',async()=>{
 const engine=new PGlite();
 try{
  await engine.exec(readFileSync(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));
  await engine.exec(platformMigration);
  await engine.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[org,user]);
  await engine.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,'member',$1)",[user,org]);
  let leased=false,transaction=false,calls=0,principal={user_id:user,organization_id:org};
  const db={connect:async()=>{assert.equal(leased,false);leased=true;return {query:async(sql,args)=>{if(sql==='BEGIN')transaction=true;const result=await engine.query(sql,args);if(['COMMIT','ROLLBACK'].includes(sql))transaction=false;return result;},release(){leased=false;}};}};
  const auth={api:{listSessions:async()=>{assert.equal(transaction,false);assert.equal(leased,false);await engine.query('SELECT 1');calls++;return [{id:'own',userId:user,token:'private-token',createdAt:'created',expiresAt:'expires'},{id:'foreign',userId:other,token:'foreign-token'}];},revokeSession:async({body})=>{assert.equal(transaction,false);assert.equal(leased,false);assert.deepEqual(body,{token:'private-token'});await engine.query('SELECT 1');calls++;}}};
  const options={db,resolvePrincipal:async()=>principal,auth,allowedOrigins:['http://localhost:3000']};
  const handler=createPlatformHandler(options),direct=createAccountSessionHandler(options);
  const call=async(h,path='',method='GET',headers={})=>{const response=await h(new Request('https://test.invalid/api/v1/account/sessions'+path,{method,headers}));return [response.status,await response.json()];};
  const [status,listed]=await call(handler);assert.equal(status,200);assert.deepEqual(listed.data,[{id:'own',created_at:'created',expires_at:'expires'}]);assert.equal(JSON.stringify(listed).includes('token'),false);
  assert.equal((await call(direct,'/foreign','DELETE'))[0],404);
  assert.equal((await call(handler,'/own','DELETE',{origin:'http://localhost:3000'}))[0],200);
  assert.equal((await engine.query('SELECT action FROM botsteam.platform_audit')).rows[0].action,'platform.session.revoked');
  const trustedWrite=await handler(new Request('https://test.invalid/api/v1/support',{method:'POST',headers:{origin:'http://localhost:3000'},body:JSON.stringify({subject:'Trusted write',description:'Allowed browser origin'})}));assert.equal(trustedWrite.status,200);
  const deniedWrite=await handler(new Request('https://test.invalid/api/v1/support',{method:'POST',headers:{origin:'https://evil.invalid'},body:'{}'}));assert.equal(deniedWrite.status,403);
  const before=calls;assert.equal((await call(handler,'/own','DELETE',{origin:'https://evil.invalid'}))[0],403);assert.equal(calls,before);
  await engine.query('UPDATE botsteam.memberships SET active=false WHERE user_id=$1',[user]);
  assert.equal((await call(handler))[0],403);assert.equal(calls,before);
  principal=null;assert.equal((await call(direct))[0],401);assert.equal(leased,false);
 }finally{await engine.close();}
});
