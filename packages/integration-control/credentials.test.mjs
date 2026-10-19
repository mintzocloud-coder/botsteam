import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopedMarketplaceReadClientResolver} from './credentials.mjs';
const binding={organizationId:'00000000-0000-4000-8000-000000000001',connectionId:'00000000-0000-4000-8000-000000000002',provider:'amazon',region:'NA',sellerId:'seller',marketplaceId:'US'};
test('server vault resolver scopes every token use and denies revoked, expired, mismatched or reconnect credentials (fixture)',async()=>{
 let state='connected',policy=true,version='1',transaction=false,checkedOut=false,vaultCalls=0,mode='valid';
 const client={release(){assert.equal(transaction,false);checkedOut=false;},async query(sql,args){
  if(sql==='BEGIN')transaction=true;if(sql==='COMMIT'||sql==='ROLLBACK')transaction=false;
  if(sql.includes('FROM botsteam.integration_connections')){assert.deepEqual(args,[binding.organizationId,binding.connectionId]);return {rows:[{id:binding.connectionId,organization_id:binding.organizationId,integration_id:'amazon',region:'NA',seller_id:'seller',marketplace_id:'US',state,evidence:{evidence_level:'live-read'}}]};}return {rows:[]};
 }};
 const resolve=createScopedMarketplaceReadClientResolver({pool:{connect:async()=>{assert.equal(checkedOut,false);checkedOut=true;return client;}},clock:()=>10000,
  loadProviderPolicy:async()=>{assert.equal(transaction,true);return {published:policy,readAllowed:true,regions:['NA']};},
  loadCredentialReference:async()=>({binding,reference:'vault://scoped',refVersion:version}),
  readVault:async request=>{assert.equal(transaction,false);assert.equal(checkedOut,false);assert.deepEqual(request,{binding,reference:'vault://scoped',refVersion:version});vaultCalls++;if(mode==='throw')throw Error('SECRET-SHOULD-NOT-LEAK');if(mode==='rotate')version='2';if(mode==='reconnect')state='authorizing';return {binding:mode==='wrong-tenant'?{...binding,organizationId:'other'}:binding,reference:'vault://scoped',refVersion:mode==='wrong-version'?'other':'1',accessToken:'fixture-secret',expiresAt:new Date(mode==='expired'?9999:20000).toISOString()};},
  createReadClient:async({accessToken,...actual})=>{assert.equal(transaction,false);assert.equal(checkedOut,false);assert.deepEqual(actual,binding);return {test:async()=>{const token=await accessToken();assert.equal(token,'fixture-secret');return {ok:true,evidence_level:'fixture'};}};}
 });
 const sdk=await resolve(binding);assert.equal(vaultCalls,0);assert.deepEqual(await sdk.test(),{ok:true,evidence_level:'fixture'});
 for(const next of ['expired','wrong-tenant','wrong-version','throw','rotate','reconnect']){mode=next;version='1';state='connected';await assert.rejects(sdk.test(),error=>error.message==='Marketplace credentials unavailable; reconnect or contact administrator');}
 mode='valid';version='1';state='revoked';const prior=vaultCalls;await assert.rejects(sdk.test());assert.equal(vaultCalls,prior);
 state='connected';policy=false;await assert.rejects(sdk.test());assert.equal(vaultCalls,prior);await assert.rejects(resolve({...binding,marketplaceId:'CA'}));assert.equal(vaultCalls,prior);
});
