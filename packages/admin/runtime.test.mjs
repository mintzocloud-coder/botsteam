import test from 'node:test';
import assert from 'node:assert/strict';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';

test('isolated runtime mounts official auth, blocks signup and cross-origin writes, and enforces containment',async()=>{
 const {createDevelopmentAdminRuntime}=await import('../../services/api/admin-runtime.mjs');
 const runtime=await createDevelopmentAdminRuntime({baseURL:'http://localhost:4321',secret:'separate-admin-secret-12345678901234567890',env:{BOTSTEAM_ADMIN_BOOTSTRAP:'operator-authorized',BOTSTEAM_ADMIN_EMAIL:'operator@fixture.test',BOTSTEAM_ADMIN_PASSWORD:'Fixture-Password-Long-1234'}});
 try{
 const call=(path,body,cookie,origin='http://localhost:4321')=>runtime.handle(new Request(`http://localhost:4321${path}`,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 assert.equal(await runtime.handle(new Request('http://localhost:4321/api/v1/administrator')),null);
 assert.equal((await call('/api/admin-auth/sign-up/email',{email:'new@fixture.test',password:'Long-password-123456',name:'New'})).ok,false);
 const login=await call('/api/admin-auth/sign-in/email',{email:'operator@fixture.test',password:'Fixture-Password-Long-1234'});assert.equal(login.status,200);
 let cookie=login.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');assert.match(cookie,/botsteam-super-admin/);
 assert.equal((await call('/api/v1/admin/session',null,cookie)).status,200);
 assert.equal((await call('/api/v1/admin/operations',{id:'hold'},cookie,'https://evil.test')).status,403);
 assert.equal((await call('/api/v1/admin/operations',{id:'hold'},cookie)).status,401);
 const enrollment=await call('/api/admin-auth/two-factor/enable',{password:'Fixture-Password-Long-1234'},cookie);assert.equal(enrollment.status,200);const setup=await enrollment.json();
 const secret=new TextDecoder().decode(base32.decode(new URL(setup.totpURI).searchParams.get('secret')));const verified=await call('/api/admin-auth/two-factor/verify-totp',{code:await createOTP(secret).totp()},cookie);assert.equal(verified.status,200);
 cookie=verified.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
 const checked=await(await call('/api/v1/admin/session',null,cookie)).json();assert.equal(checked.mfaRequired,true);assert.equal(checked.mfaFresh,true);
 assert.equal((await call('/api/v1/admin/operations',{id:'hold'},cookie)).status,201);
 assert.equal((await call('/api/v1/admin/operations/hold/contain',{expectedVersion:1,scope:'global'},cookie)).status,200);
 await assert.rejects(runtime.assertRuntimeAllowed({organizationId:'tenant'}),/contained/);
 assert.equal(await runtime.evidence.verify({kind:'models',id:'x',release:{},evidence:[{id:'unknown'}],actor:{userId:'admin'}}),false);
 await assert.rejects(runtime.evidence.record({verifierCredential:'anything'}),/Trusted verifier/);
 }finally{await runtime.close();}
});

test('runtime rejects shared customer credentials and database paths before opening storage',async()=>{
 const {createDevelopmentAdminRuntime}=await import('../../services/api/admin-runtime.mjs');
 const options={baseURL:'http://localhost:4321',secret:'separate-admin-secret-12345678901234567890',env:{}};
 await assert.rejects(createDevelopmentAdminRuntime({...options,customerSecret:options.secret}),/independent/);
 await assert.rejects(createDevelopmentAdminRuntime({...options,dataDir:'/tmp/shared-identity',customerDataDir:'/tmp/shared-identity'}),/independent/);
});

test('persistent admin runtime reopens without resetting grants, containment, or audit protection',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {createDevelopmentAdminRuntime}=await import('../../services/api/admin-runtime.mjs');
 const directory=await mkdtemp(join(tmpdir(),'bt-admin-reopen-'));
 const options={dataDir:join(directory,'identity'),baseURL:'http://localhost:4321',secret:'separate-admin-secret-12345678901234567890',env:{BOTSTEAM_ADMIN_BOOTSTRAP:'operator-authorized',BOTSTEAM_ADMIN_EMAIL:'operator@fixture.test',BOTSTEAM_ADMIN_PASSWORD:'Fixture-Password-Long-1234'}};
 let runtime;
 try{
 runtime=await createDevelopmentAdminRuntime(options);
 const actor=(await runtime.db.query('SELECT user_id FROM botsteam_admin.grants')).rows[0].user_id;
 await runtime.db.query("INSERT INTO botsteam_admin.kill_switches(scope,contained,actor,reason) VALUES('global',true,$1,'restart diagnostic')",[actor]);
 await runtime.db.query("INSERT INTO botsteam_admin.audit(id,actor,action,section,resource_id,details) VALUES('restart-proof',$1,'contain','operations','global','{}')",[actor]);
 await runtime.close();runtime=null;
 runtime=await createDevelopmentAdminRuntime({...options,env:{}});
 assert.equal((await runtime.db.query('SELECT user_id FROM botsteam_admin.grants WHERE active=true')).rows[0].user_id,actor);
 await assert.rejects(runtime.assertRuntimeAllowed({}),/contained/);
 await assert.rejects(runtime.db.query("UPDATE botsteam_admin.audit SET action='changed' WHERE id='restart-proof'"),/append only/);
 assert.equal((await runtime.db.query("SELECT action FROM botsteam_admin.audit WHERE id='restart-proof'")).rows[0].action,'contain');
 }finally{if(runtime)await runtime.close();await rm(directory,{recursive:true,force:true});}
});
