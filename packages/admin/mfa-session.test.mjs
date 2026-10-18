import {test} from 'node:test';import assert from 'node:assert/strict';
import {createOTP} from '@better-auth/utils/otp';import {base32} from '@better-auth/utils/base32';
import {createFixturePostgresIdentity} from '../identity/fixture-postgres.mjs';
import {createMfaSessionHandler,hasFreshMfaProof,mfaSessionMigration} from './mfa-session.mjs';
const origin='http://localhost:4100';
test('official TOTP and backup challenges persist bounded session-specific proof; password and stale sessions denied',{timeout:60000},async()=>{
 const fixture=await createFixturePostgresIdentity({baseURL:origin,secret:'mfa-fixture-secret-000000000000000000000',trustedOrigins:[origin],emailAndPassword:true});
 try{await fixture.client.exec(mfaSessionMigration);let now=Date.now(),cookies=new Map();const clock=()=>new Date(now),handler=createMfaSessionHandler({auth:fixture.auth,db:fixture.client,clock});
 const headers=()=>({origin,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')});
 const call=async(path,body)=>{const response=await handler(new Request(origin+'/api/auth/'+path,{method:body?'POST':'GET',headers:headers(),...(body?{body:JSON.stringify(body)}:{})}));for(const c of response.headers.getSetCookie()){const [pair]=c.split(';'),i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1));}return response;};
 const session=()=>fixture.auth.api.getSession({headers:new Headers(headers()),query:{disableCookieCache:true}}),proof=s=>hasFreshMfaProof({db:fixture.client,sessionId:s?.session?.id,userId:s?.user?.id,clock});
 assert.equal((await call('sign-up/email',{name:'MFA proof fixture',email:'proof@example.test',password:'Fixture-password-123456',mfa:true})).status,200);assert.equal(await proof(await session()),false);
 const setup=await (await call('two-factor/enable',{password:'Fixture-password-123456'})).json();const raw=new TextDecoder().decode(base32.decode(new URL(setup.totpURI).searchParams.get('secret'))),code=await createOTP(raw).totp();
 assert.equal((await call('two-factor/verify-totp',{code})).status,200);const enrolled=await session();assert.equal(await proof(enrolled),true);assert.equal(await hasFreshMfaProof({db:fixture.client,sessionId:enrolled.session.id,userId:'00000000-0000-0000-0000-000000000001',clock}),false);
 now+=300000;assert.equal(await proof(enrolled),false);now-=300000;
 await call('sign-out',{});assert.equal(await proof(enrolled),false);cookies=new Map();const login=await call('sign-in/email',{email:'proof@example.test',password:'Fixture-password-123456',mfa:true});assert.equal((await login.json()).twoFactorRedirect,true);assert.equal(await proof(await session()),false);assert.equal((await call('two-factor/verify-backup-code',{code:'invalid-code'})).ok,false);assert.equal(await proof(await session()),false);
 assert.equal((await call('two-factor/verify-backup-code',{code:setup.backupCodes[0]})).status,200);const verified=await session();assert.equal(await proof(verified),true);
 await fixture.client.query('UPDATE identity."user" SET two_factor_enabled=false WHERE id=$1',[verified.user.id]);assert.equal(await proof(verified),false);
 }finally{await fixture.close();}
});
