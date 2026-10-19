import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {BusinessRepository,createBusinessService} from '../src/index.js';
const actor={authenticated:true,tenantId:'a',actorId:'actor',scopes:['business:read','business:write'],productRights:['ai-staff']};
const input=(minor,taxBasis='cash')=>({period:'2026-10',taxBasis,rows:[{id:'r',reference:'sale',currency:'USD',minor,kind:'revenue',actual:true},{id:'e',reference:'estimate',currency:'EUR',minor:30,kind:'fee',actual:false},{id:'dup',reference:'sale',currency:'USD',minor:999,kind:'revenue',actual:true}]});
test('durable finance report envelopes compare with current source grants without saving comparison',async()=>{
 const db=new PGlite();try{
 const repo=new BusinessRepository(db,()=>({tenantId:'a',actorId:'actor',capabilities:actor.scopes}));await repo.migrate();let allowed=true;
 const service=(who=actor)=>createBusinessService({repository:p=>new BusinessRepository(db,()=>({tenantId:p.tenantId,actorId:p.actorId,capabilities:p.scopes})),resolvePrincipal:async()=>who,resolveSource:async(p,id,x)=>({id,revision:1,authorized:true,tenantId:p.tenantId,contentHash:x.contentHash}),resolveRecordSource:async(p,s)=>({...s,authorized:allowed&&p.actorId==='actor',tenantId:p.tenantId})});
 const post=async(p)=>{const r=await service()(new Request('http://test/business/finance/reports',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceId:'source',input:p})}));assert.equal(r.status,201);return r.json();};
 const b=await post(input(100)),c=await post(input(150));assert.equal(c.kind,'finance.report');assert.equal(c.revision,1);assert.match(c.digest,/^[a-f0-9]{64}$/);assert.equal(c.payload.anomalies[0].code,'DUPLICATE_REFERENCE');assert.deepEqual(c.payload.uncertainties,['COSTS_MISSING']);
 const url=`http://test/business/finance/compare?baselineId=${b.id}&currentId=${c.id}`;
 let r=await service()(new Request(url));assert.equal(r.status,200);const comparison=await r.json();assert.equal(comparison.deltas.USD.actualNetMinor,50);assert.equal(comparison.deltas.EUR.estimatedNetMinor,0);assert.equal(comparison.baseline.digest,b.digest);assert.equal(comparison.financialWritesAllowed,false);assert.equal((await repo.read('workspace-state')).revision,2);
 allowed=false;assert.equal((await service()(new Request(url))).status,403);allowed=true;assert.equal((await service({...actor,actorId:'revoked'})(new Request(url))).status,403);assert.equal((await service({...actor,tenantId:'b'})(new Request(url))).status,404);
 const incompatible=await post(input(160,'accrual'));assert.equal((await service()(new Request(url.replace(c.id,incompatible.id)))).status,400);
 const huge=await post(input(Number.MAX_SAFE_INTEGER));const negative={...input(0),rows:[{id:'r',reference:'cost',currency:'USD',minor:Number.MAX_SAFE_INTEGER,kind:'cost',actual:true}]};const low=await post(negative);assert.equal((await service()(new Request(`http://test/business/finance/compare?baselineId=${low.id}&currentId=${huge.id}`))).status,400);
 }finally{await db.close();}
});
