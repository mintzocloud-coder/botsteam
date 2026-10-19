import test from 'node:test';
import assert from 'node:assert/strict';
import {createAmazonOperationalReadClient} from './amazon-reads.mjs';
const config={region:'NA',sellerId:'server-seller',marketplaceId:'US',accessToken:async()=> 'fixture-token',evidenceLevel:'fixture'};
const inventory=(nextToken)=>({payload:{granularity:{granularityType:'Marketplace',granularityId:'US'},inventorySummaries:[{sellerSku:'fixture-sku',totalQuantity:2}]},...(nextToken?{pagination:{nextToken}}:{})});
test('fixture inventory follows provider tokens within fixed GET allowlist and bounded pages',async()=>{
 let calls=0;const api=createAmazonOperationalReadClient({...config,maxPages:2,fetchImpl:async(url,options)=>{calls++;const u=new URL(url);assert.equal(u.origin,'https://sellingpartnerapi-na.amazon.com');assert.equal(u.pathname,'/fba/inventory/v1/summaries');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers['x-amz-access-token'],'fixture-token');assert.deepEqual([...u.searchParams.keys()].sort(),['details','granularityId','granularityType','marketplaceIds',...(calls>1?['nextToken']:[])].sort());assert.equal(u.searchParams.get('marketplaceIds'),'US');if(calls===2)assert.equal(u.searchParams.get('nextToken'),'provider token&x=1');return Response.json(inventory(calls===1?'provider token&x=1':'more'));}});
 const result=await api.inventorySummaries({details:true});assert.equal(result.evidence_level,'fixture');assert.equal(result.pages,2);assert.equal(result.items.length,2);assert.equal(result.complete,false);assert.equal(result.truncated,true);assert.equal(calls,2);
 await assert.rejects(api.inventorySummaries({marketplaceIds:'OTHER'}));assert.equal(calls,2);
});
test('fixture listing uses bound seller/marketplace and one encoded SKU segment',async()=>{
 const api=createAmazonOperationalReadClient({...config,region:'EU',fetchImpl:async(url,options)=>{const u=new URL(url);assert.equal(u.origin,'https://sellingpartnerapi-eu.amazon.com');assert.equal(u.pathname,'/listings/2021-08-01/items/server-seller/a%2Fb%3Fx%3D1');assert.equal(u.searchParams.get('marketplaceIds'),'US');assert.equal(u.searchParams.get('includedData'),'summaries');assert.equal(options.method,'GET');return Response.json({sku:'a/b?x=1',summaries:[{marketplaceId:'US',asin:'fixture'}],attributes:{secret:'excluded'}});}});
 const result=await api.listing({sku:'a/b?x=1'});assert.equal(result.evidence_level,'fixture');assert.equal(result.attributes,undefined);await assert.rejects(api.listing({sku:'..'}));await assert.rejects(api.listing({sku:'sku',sellerId:'other'}));
});
test('fixture malformed, cross-marketplace, repeated-token, oversized and HTTP failures fail closed',async()=>{
 for(const body of [{},inventory('repeat'),{...inventory(),payload:{...inventory().payload,granularity:{granularityType:'Marketplace',granularityId:'OTHER'}}}]){
  const api=createAmazonOperationalReadClient({...config,fetchImpl:async()=>Response.json(body)});await assert.rejects(api.inventorySummaries());
 }
 await assert.rejects(createAmazonOperationalReadClient({...config,maxItems:1,fetchImpl:async()=>Response.json({...inventory(),payload:{...inventory().payload,inventorySummaries:[{},{}]}})}).inventorySummaries());
 await assert.rejects(createAmazonOperationalReadClient({...config,maxResponseBytes:8,fetchImpl:async()=>Response.json(inventory())}).inventorySummaries());
 await assert.rejects(createAmazonOperationalReadClient({...config,fetchImpl:async()=>new Response('secret provider error',{status:403})}).inventorySummaries(),/Amazon read failed \(403\)/);
 await assert.rejects(createAmazonOperationalReadClient({...config,fetchImpl:async()=>Response.json({sku:'sku',summaries:[{marketplaceId:'OTHER'}]})}).listing({sku:'sku'}));
 assert.throws(()=>createAmazonOperationalReadClient({...config,region:'https://attacker.invalid'}));assert.throws(()=>createAmazonOperationalReadClient({...config,maxPages:6}));
});
