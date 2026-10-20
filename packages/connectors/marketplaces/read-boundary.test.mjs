import test from 'node:test';import assert from 'node:assert/strict';import {createAmazonReadClient} from './index.mjs';
test('participation fixture evidence remains fixture and redirects cannot forward credentials',async()=>{
 const client=createAmazonReadClient({region:'NA',accessToken:async()=>'fixture-token',fetchImpl:async(url,options)=>{assert.equal(url,'https://sellingpartnerapi-na.amazon.com/sellers/v1/marketplaceParticipations');assert.equal(options.redirect,'error');assert.equal(options.method,'GET');return Response.json({payload:[{marketplace:{id:'US'},participation:{isParticipating:true}}]});}});
 assert.equal((await client.test()).evidence_level,'fixture');
});
test('participation response bounds and malformed identities deny the read',async()=>{
 const make=body=>createAmazonReadClient({region:'NA',accessToken:async()=>'fixture',fetchImpl:async()=>Response.json(body)});
 await assert.rejects(make({payload:[{marketplace:{id:'US'}}]}).test(),/invalid/);
 await assert.rejects(make({payload:[],padding:'x'.repeat(1048576)}).test(),/limit/);
});
