import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
import {createIntegrationHandler,integrationMigration,connectionLifecycleMigration,resolveIntegrationClient} from './index.mjs';import {createFixtureMarketplaceAdapter,createAmazonReadClient,createFlipkartReadClient} from '../connectors/marketplaces/index.mjs';
const A='00000000-0000-0000-0000-000000000001',B='00000000-0000-0000-0000-000000000002';
const principal=organization_id=>({user_id:'owner',organization_id,memberships:[{organization_id,status:'active',role:'Owner',product_rights:['hosted-mcp']}]});
test('PostgreSQL fixture authorization, identity binding, grants, tenant denial, revocation, and evidence',async()=>{
 const db=new PGlite();await db.exec(integrationMigration+connectionLifecycleMigration);let org=A;
 const registry=[{id:'amazon',published:true,regions:['NA'],adapter:createFixtureMarketplaceAdapter(),tools:[{id:'inventory.read',version:1,scope:'inventory:read',published:true}]},{id:'draft',published:false,regions:['NA']}];
 const handler=createIntegrationHandler({db,resolvePrincipal:async()=>principal(org),registry});
 const call=async(path,body,method=body?'POST':'GET')=>{const r=await handler(new Request(`http://fixture/api/v1/${path}`,{method,...(body?{body:JSON.stringify(body),headers:{'content-type':'application/json'}}:{})}));return {status:r.status,...await r.json()};};
 try {
 assert.deepEqual((await call('integrations')).data.map(x=>x.id),['amazon']);
 assert.equal((await call('connections',{integration_id:'amazon',region:'NA',verified:true})).status,400);
 const begin=await call('connections',{integration_id:'amazon',region:'NA'});assert.equal(begin.status,201);const id=begin.data.id,state=new URL(begin.data.authorization_url).searchParams.get('state');
 assert.equal((await call(`connections/${id}/callback`,{state:'forged',code:'fixture-authorized'})).status,409);
 const verified=await call(`connections/${id}/callback`,{state,code:'fixture-authorized'});assert.equal(verified.metadata.evidence_level,'fixture');
 assert.equal((await call(`connections/${id}/callback`,{state,code:'fixture-authorized'})).status,409);
 assert.equal((await call('connection-tests',{connection_id:id})).data.read_only,true);
 const grant={name:'Claude',account_ids:[id],scopes:['inventory:read'],tool_versions:['inventory.read@1'],expires_at:new Date(Date.now()+86400000).toISOString()};
 assert.equal((await call('clients',{...grant,scopes:['finance:write']})).status,403);
 const client=await call('clients',grant);assert.equal(client.status,201);assert.ok(client.data.token);assert.equal((await resolveIntegrationClient({db,organization_id:A,token:client.data.token})).id,client.data.id);assert.equal(await resolveIntegrationClient({db,organization_id:B,token:client.data.token}),null);assert.equal('token' in (await call('clients')).data[0],false);
 org=B;assert.deepEqual((await call('connections')).data,[]);assert.equal((await call('connection-tests',{connection_id:id})).status,404);org=A;
 await call(`connections/${id}/revoke`,{});assert.equal(await resolveIntegrationClient({db,organization_id:A,token:client.data.token}),null);assert.ok((await call('clients')).data[0].revoked_at);assert.equal((await call('connection-tests',{connection_id:id})).status,409);assert.ok((await call('activity')).data.length>=4);
 }finally{await db.close();}
});
test('principal and current subscription gates fail closed',async()=>{const handler=createIntegrationHandler({db:{},resolvePrincipal:async()=>null});assert.equal((await handler(new Request('http://x/api/v1/integrations'))).status,401);});
test('Amazon read client uses fixed regional endpoint and validates response, no writes',async()=>{let request;const api=createAmazonReadClient({region:'NA',accessToken:async()=> 'secret',fetchImpl:async(url,opts)=>{request={url,opts};return Response.json({payload:[{marketplace:{id:'US'},participation:{isParticipating:true}}]},{headers:{'x-amzn-requestid':'receipt'}});}});const r=await api.test();assert.equal(r.evidence_level,'fixture');assert.equal(r.read_only,true);assert.equal(request.url,'https://sellingpartnerapi-na.amazon.com/sellers/v1/marketplaceParticipations');assert.equal(request.opts.method,'GET');assert.equal(request.opts.redirect,'error');assert.equal(r.receipt,'receipt');assert.throws(()=>createAmazonReadClient({region:'http://evil',accessToken:async()=>''}));});
