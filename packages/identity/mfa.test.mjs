import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOTP} from '@better-auth/utils/otp';
import {base32} from '@better-auth/utils/base32';
import {createFixturePostgresIdentity} from './fixture-postgres.mjs';
const origin='http://localhost:4100';
test('official TOTP enrollment encrypts secrets and password login requires second factor',{timeout:60000},async()=>{
 const fixture=await createFixturePostgresIdentity({baseURL:origin,secret:'mfa-fixture-secret-000000000000000000000',trustedOrigins:[origin],emailAndPassword:true});
 try{
  let cookies=new Map();
  const call=async(path,body)=>{const r=await fixture.auth.handler(new Request(origin+'/api/auth/'+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')},...(body?{body:JSON.stringify(body)}:{})}));for(const c of r.headers.getSetCookie()){const first=c.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}return r;};
  assert.equal((await call('sign-up/email',{name:'MFA fixture',email:'mfa@example.test',password:'Fixture-password-123456'})).status,200);
  const setup=await call('two-factor/enable',{password:'Fixture-password-123456'});assert.equal(setup.status,200);const enrollment=await setup.json();assert.ok(enrollment.backupCodes.length);
  const encoded=new URL(enrollment.totpURI).searchParams.get('secret');const raw=new TextDecoder().decode(base32.decode(encoded));const code=await createOTP(raw).totp();
  const stored=(await fixture.client.query('SELECT secret,backup_codes FROM identity.two_factor')).rows[0];assert.notEqual(stored.secret,raw);assert.ok(!stored.backup_codes.includes(enrollment.backupCodes[0]));
  assert.equal((await call('two-factor/verify-totp',{code})).status,200);
  assert.equal((await (await call('get-session')).json()).user.twoFactorEnabled,true);
  await call('sign-out',{});cookies=new Map();
  const login=await call('sign-in/email',{email:'mfa@example.test',password:'Fixture-password-123456'});assert.equal(login.status,200);assert.equal((await login.json()).twoFactorRedirect,true);
  assert.equal(await (await call('get-session')).json(),null);
  assert.equal((await call('two-factor/verify-backup-code',{code:enrollment.backupCodes[0]})).status,200);
  assert.ok((await (await call('get-session')).json()).user.id);
  await call('sign-out',{});cookies=new Map();await call('sign-in/email',{email:'mfa@example.test',password:'Fixture-password-123456'});
  assert.equal((await call('two-factor/verify-backup-code',{code:enrollment.backupCodes[0]})).ok,false);
 }finally{await fixture.close();}
});
