import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {ToolRegistry} from './index.js';
import {createCustomerMcpService} from './customer-mcp.js';
import {createMarketplaceReadTools,amazonParticipationReadContract as contract,amazonInventoryReadContract,amazonListingReadContract} from './marketplace-read.js';
// Explicit fixture accounting adapter; durable SQL policy is exercised separately.
const readMetering={reserve:async ref=>({...ref,allowed:true}),finish:async()=>({recorded:true})};
const organizationId='00000000-0000-4000-8000-000000000001',slotId='00000000-0000-4000-8000-000000000002',connectionId='00000000-0000-4000-8000-000000000003';
test('signed hosted participation read binds server identities and blocks current revocations before SDK resolution (fixture)',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('EdDSA');const resource='https://mcp.example/customer',issuer='https://auth.example';
 const grant={id:'g',user_id:'u',client_id:'c',organization_id:organizationId,resource,account_ids:[connectionId],scopes:['marketplace:read'],tool_versions:[`${contract.id}@1`],expires_at:new Date(Date.now()+60000).toISOString()};
 let assigned=true,member=true,product=true,provider=true,currentGrant=grant,resolutions=0,reads=0,inTransaction=false,checkedOut=false,revokeDuringResolve=false;
 const slot={id:slotId,provider:'amazon',connection_id:connectionId,verified_seller_id:'seller',marketplace_id:'US'};
 const client={release(){assert.equal(inTransaction,false);checkedOut=false;},async query(sql,args){
  if(sql==='BEGIN'){assert.equal(inTransaction,false);inTransaction=true;}
  if(sql==='COMMIT'||sql==='ROLLBACK')inTransaction=false;
  if(sql.includes('FROM botsteam.oauth_grants')){assert.equal(args[1],'g');assert.equal(args[2],'u');return {rows:currentGrant?[currentGrant]:[]};}
  if(sql.includes('integration_connection_slots'))return {rows:assigned?[slot]:[]};
  if(sql.includes('FROM botsteam.integration_connections'))return {rows:[{id:connectionId,integration_id:'amazon',region:'NA',seller_id:'seller',marketplace_id:'US'}]};
  return {rows:[]};
 }};
 const pool={connect:async()=>{assert.equal(checkedOut,false);checkedOut=true;return client;}};const registry=new ToolRegistry();registry.publish(contract);
 const loadCurrentAuthority=async()=>({membershipActive:member,providerAuthorized:provider,productRights:product?['hosted-mcp']:[]});
 const tools=createMarketplaceReadTools({pool,registry,loadCurrentAuthority,resolveReadClient:async binding=>{
  assert.equal(inTransaction,false);assert.equal(checkedOut,false);
  if(revokeDuringResolve)assigned=false;
  resolutions++;assert.deepEqual(binding,{organizationId,connectionId,provider:'amazon',region:'NA',sellerId:'seller',marketplaceId:'US'});
  return {test:async()=>{assert.equal(inTransaction,false);assert.equal(checkedOut,false);reads++;return {ok:true,read_only:true,evidence_level:'fixture',marketplaces:[{id:'US',participating:true},{id:'CA',participating:true}],receipt:'fixture-only'};}};
 }});
 const handle=createCustomerMcpService({readMetering,pool,registry,loadCurrentAuthority,tools,organizationId,slotId,resource,issuer,keySet:publicKey,grantStore:{resolve:async()=>grant},tokenActive:async()=>true});
 const token=await new SignJWT({organization_id:organizationId,grant_id:'g',client_id:'c',jti:'fixture',scope:'marketplace:read'}).setProtectedHeader({alg:'EdDSA',typ:'at+jwt'}).setIssuer(issuer).setAudience(resource).setSubject('u').setIssuedAt().setExpirationTime('1m').sign(privateKey);
 const request=()=>new Request(resource,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tools[0].name,arguments:{payload:{}}}})});
 const response=await (await handle(request())).json();const observation=JSON.parse(response.result.content[0].text).result;
 assert.deepEqual(observation.marketplaces,[{id:'US',participating:true}]);assert.equal(observation.evidence_level,'fixture');assert.equal(resolutions,1);
 for(const mutate of [()=>{currentGrant=null;},()=>{currentGrant={...grant,user_id:'other'};},()=>{currentGrant={...grant,scopes:[]};},()=>{currentGrant={...grant,tool_versions:[]};},()=>{currentGrant={...grant,account_ids:[]};}]){
  mutate();const denied=await (await handle(request())).json();assert.equal(denied.result.isError,true);assert.equal(resolutions,1);
 }
 currentGrant=grant;assigned=false;assert.equal((await handle(request())).status,401);assigned=true;
 for(const key of ['member','product','provider']){if(key==='member')member=false;if(key==='product')product=false;if(key==='provider')provider=false;assert.equal((await handle(request())).status,401);member=product=provider=true;}
 await assert.rejects(tools[0].adapter({marketplaceId:'CA'},{organizationId,slotId,principalId:'u',grantId:'g',provider:'amazon'}));
 revokeDuringResolve=true;const revoked=await (await handle(request())).json();assert.equal(revoked.result.isError,true);assert.equal(resolutions,2);assert.equal(reads,1);assigned=true;revokeDuringResolve=false;
 registry.revoke(contract.id,'1');await assert.rejects(tools[0].adapter({},{organizationId,slotId,principalId:'u',grantId:'g',provider:'amazon'}));assert.equal(reads,1);assert.equal(resolutions,2);
});

test('signed operational hosted read invokes only selected published tool with bound identities (fixture)',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('EdDSA');const resource='https://mcp.example/operations',issuer='https://auth.example';
 const contracts=[amazonInventoryReadContract,amazonListingReadContract];const registry=new ToolRegistry();for(const c of contracts)registry.publish(c);
 const grant={id:'g',user_id:'u',organization_id:organizationId,account_ids:[connectionId],scopes:['inventory:read','catalog:read'],tool_versions:contracts.map(c=>`${c.id}@1`),expires_at:new Date(Date.now()+60000).toISOString()};
 let transaction=false,reads=0,revoke=false;
 const client={release(){assert.equal(transaction,false);},async query(sql){if(sql==='BEGIN')transaction=true;if(sql==='COMMIT'||sql==='ROLLBACK')transaction=false;
  if(sql.includes('FROM botsteam.oauth_grants'))return {rows:[grant]};
  if(sql.includes('integration_connection_slots'))return {rows:[{id:slotId,connection_id:connectionId,provider:'amazon',verified_seller_id:'seller',marketplace_id:'US'}]};
  if(sql.includes('FROM botsteam.integration_connections'))return {rows:[{id:connectionId,integration_id:'amazon',region:'NA',seller_id:'seller',marketplace_id:'US'}]};return {rows:[]};}};
 const pool={connect:async()=>client};const loadCurrentAuthority=async()=>({membershipActive:true,providerAuthorized:true,productRights:['hosted-mcp']});
 const resolveReadClient=async binding=>{assert.equal(transaction,false);assert.equal(binding.sellerId,'seller');assert.equal(binding.marketplaceId,'US');if(revoke)grant.tool_versions=[];return {
  inventorySummaries:async payload=>{assert.equal(transaction,false);assert.deepEqual(payload,{details:true});reads++;return {ok:true,read_only:true,evidence_level:'fixture',marketplaceId:'US',items:[{sellerSku:'sku',totalQuantity:2}],pages:1,complete:true,truncated:false,receipts:['fixture']};},
  listing:async payload=>{assert.equal(transaction,false);reads++;return {ok:true,read_only:true,evidence_level:'fixture',marketplaceId:'US',sku:payload.sku,summaries:[{marketplaceId:'OTHER'}]};}
 };};
 const tools=createMarketplaceReadTools({pool,registry,loadCurrentAuthority,resolveReadClient,toolIds:contracts.map(c=>c.id)});assert.deepEqual(tools.map(t=>t.name),['amazon_inventory_summaries_read','amazon_listing_summary_read']);
 assert.throws(()=>createMarketplaceReadTools({pool,registry,loadCurrentAuthority,resolveReadClient}));
 const handle=createCustomerMcpService({readMetering,pool,registry,loadCurrentAuthority,tools,organizationId,slotId,resource,issuer,keySet:publicKey,grantStore:{resolve:async()=>grant},tokenActive:async()=>true});
 const token=await new SignJWT({organization_id:organizationId,grant_id:'g',client_id:'c',jti:'fixture-operation',scope:'inventory:read catalog:read'}).setProtectedHeader({alg:'EdDSA',typ:'at+jwt'}).setIssuer(issuer).setAudience(resource).setSubject('u').setIssuedAt().setExpirationTime('1m').sign(privateKey);
 const invoke=async(name,payload)=>(await (await handle(new Request(resource,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{payload}}})}))).json()).result;
 const success=await invoke(tools[0].name,{details:true});assert.equal(JSON.parse(success.content[0].text).result.evidence_level,'fixture');assert.equal(reads,1);
 assert.equal((await invoke(tools[0].name,{marketplaceId:'OTHER'})).isError,true);assert.equal(reads,1);
 assert.equal((await invoke(tools[1].name,{sku:'sku'})).isError,true);assert.equal(reads,2);
 revoke=true;assert.equal((await invoke(tools[0].name,{details:true})).isError,true);assert.equal(reads,2);
});
