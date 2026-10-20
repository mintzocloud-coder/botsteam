import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {BusinessRepository,createBusinessService} from '../src/index.js';
test('durable immutable industry packs calculate typed findings with exact grant and current configuration source',async()=>{
 const db=new PGlite();try{
 const principal={authenticated:true,tenantId:'a',actorId:'actor',scopes:['business:read','business:write'],productRights:['ai-staff']};let allowed=true;let expectedInput;let reject=false;
 const repo=new BusinessRepository(db,()=>({...principal,capabilities:principal.scopes}));await repo.migrate();
 const service=()=>createBusinessService({repository:repo,resolvePrincipal:async()=>principal,resolveSource:async(p,id,grant)=>{assert.equal(grant.contentHash,createHash('sha256').update(JSON.stringify({input:expectedInput})).digest('hex'));return {id,revision:1,authorized:!reject,tenantId:p.tenantId,contentHash:grant.contentHash};},resolveRecordSource:async(p,s)=>({...s,authorized:allowed,tenantId:p.tenantId}),clock:()=>new Date('2026-10-20T00:00:00Z')});
 const post=async(path,input)=>{expectedInput=input;return service()(new Request('http://test/business/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceId:'source',input})}));};
 const packs=await (await service()(new Request('http://test/business/industry/packs'))).json();assert.deepEqual(packs.items.map(p=>p.id),['wholesale','manufacturing','agency','service']);
 const rows={wholesale:[{id:'q',supplier:'Vendor',minor:50,currency:'USD'}],manufacturing:[{id:'stock',ordered:8,available:3}],agency:[{id:'ad',spendMinor:100,clicks:4}],service:[{id:'appointment',endsAt:'2026-10-19T00:00:00Z'}]};
 for(const pack of packs.items){let response=await post(`industry/packs/${pack.id}/configurations`,{confirmed:true,profile:'Confirmed business profile',goal:'Review operations',nextAt:'2026-10-21T00:00:00Z'});assert.equal(response.status,201);const config=await response.json();assert.equal(config.revision,1);assert.equal(config.payload.immutable,true);
 const input={configurationId:config.id,configurationRevision:1,rows:rows[pack.id]};response=await post(`industry/configurations/${config.id}/run`,input);assert.equal(response.status,201);const run=await response.json();assert.equal(run.kind,'industry.run');assert.equal(run.payload.configuration.digest,config.digest);assert.equal(run.payload.plan.length,1);assert.equal(run.payload.financialWritesAllowed,false);assert.equal(run.payload.externalWritesAllowed,false);
 if(pack.id==='manufacturing')assert.equal(run.payload.findings[0].shortage,5);if(pack.id==='agency')assert.equal(run.payload.findings[0].costPerClickMinor,25);if(pack.id==='service')assert.equal(run.payload.findings[0].completed,true);
 allowed=false;assert.equal((await post(`industry/configurations/${config.id}/run`,input)).status,403);allowed=true;assert.equal((await post(`industry/configurations/${config.id}/run`,{...input,configurationRevision:2})).status,409);assert.equal((await post(`industry/configurations/${config.id}/run`,{...input,rows:[]})).status,400);reject=true;assert.equal((await post(`industry/configurations/${config.id}/run`,input)).status,403);reject=false;
 assert.equal((await service()(new Request(`http://test/business/industry/configurations/${config.id}`))).status,200);
 }
 assert.equal((await (await service()(new Request('http://test/business/industry/configurations'))).json()).items.length,4);
 }finally{await db.close();}
});
