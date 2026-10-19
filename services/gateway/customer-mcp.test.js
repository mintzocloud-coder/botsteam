import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {createCustomerMcpService} from './customer-mcp.js';
import {ToolRegistry} from './index.js';
// Explicit fixture accounting adapter; durable SQL policy is exercised separately.
const readMetering={reserve:async ref=>({...ref,allowed:true}),finish:async()=>({recorded:true})};
const organizationId='00000000-0000-4000-8000-000000000001',slotId='00000000-0000-4000-8000-000000000002',connection='00000000-0000-4000-8000-000000000003';
test('signed customer resource resolves connection IDs, rechecks current authority and challenges',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('EdDSA');const resource='https://mcp.example/tenants/fixed/slots/fixed',issuer='https://auth.example';let active=true,member=true,connected=true,calls=0,loads=0;
 const grant={id:'g',user_id:'u',client_id:'c',resource,organization_id:organizationId,account_ids:[connection],scopes:['catalog:read'],tool_versions:['catalog@1'],expires_at:new Date(Date.now()+60000).toISOString()};
 const registry=new ToolRegistry();registry.publish({id:'catalog',version:'1',provider:'amazon',risk:'read',schemaVersion:'1',inputSchema:{type:'object',additionalProperties:false}});
 const client={release(){},async query(sql,args){if(sql.includes('integration_connection_slots')){assert.deepEqual(args,[organizationId,[connection]]);return {rows:connected?[{id:slotId,provider:'amazon',connection_id:connection}]:[]};}return {rows:[]};}};
 let quotaAllowed=true;const metered={...readMetering,reserve:async ref=>{if(!quotaAllowed)throw Error('Fixture quota denied');return readMetering.reserve(ref);}};
 const handle=createCustomerMcpService({readMetering:metered,pool:{connect:async()=>client},organizationId,slotId,resource,issuer,keySet:publicKey,grantStore:{resolve:async()=>grant},tokenActive:async()=>active,registry,loadCurrentAuthority:async({client:c})=>{assert.equal(c,client);loads++;return {membershipActive:member,providerAuthorized:true,productRights:['hosted-mcp']};},tools:[{toolId:'catalog',version:'1',name:'catalog_read',schemaVersion:'1',scope:'catalog:read',adapter:async()=>{calls++;return {observed:'server-sdk-test'};}}]});
 const token=await new SignJWT({organization_id:organizationId,grant_id:'g',client_id:'c',jti:'j',scope:'catalog:read'}).setProtectedHeader({alg:'EdDSA',typ:'at+jwt'}).setIssuer(issuer).setAudience(resource).setSubject('u').setIssuedAt().setExpirationTime('1m').sign(privateKey);
 const req=(method='tools/list',bearer=token)=>new Request(resource,{method:'POST',headers:{Authorization:`Bearer ${bearer}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,...(method==='tools/call'?{params:{name:'catalog_read',arguments:{payload:{}}}}:{})})});
 const meta=await handle(new Request('https://mcp.example/.well-known/oauth-protected-resource/tenants/fixed/slots/fixed'));assert.equal((await meta.json()).resource,resource);
 assert.equal((await handle(req('tools/list','invalid'))).headers.get('www-authenticate'),`Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource/tenants/fixed/slots/fixed"`);
 const listed=await (await handle(req())).json();assert.equal(listed.result.tools[0].name,'catalog_read');
 const result=await (await handle(req('tools/call'))).json();assert.equal(result.result.isError,undefined);assert.equal(calls,1);assert.equal(loads,3);
 quotaAllowed=false;assert.equal((await(await handle(req('tools/call'))).json()).result.isError,true);assert.equal(calls,1);quotaAllowed=true;
 connected=false;assert.equal((await handle(req())).status,401);connected=true;member=false;assert.equal((await handle(req())).status,401);member=true;active=false;assert.equal((await handle(req())).status,401);
 assert.equal((await handle(new Request('https://mcp.example/tenants/other/slots/fixed'))).status,404);assert.equal(calls,1);
});
test('hosted composition requires durable accounting before serving any read',()=>{assert.throws(()=>createCustomerMcpService({pool:{connect:async()=>{}},organizationId,slotId,resource:'https://mcp.example/mcp',issuer:'https://auth.example',registry:new ToolRegistry(),tools:[],loadCurrentAuthority:async()=>({})}),/Durable read metering required/)});
