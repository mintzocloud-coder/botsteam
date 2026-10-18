import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationOutcome,freezeSelection,variantSignature,simplifiedPrice} from '../src/index.js';
test('submission or undocumented provider status never implies a live listing',()=>{
 assert.deepEqual(publicationOutcome({status:'submitted'}),{state:'submitted',verified:false});
 assert.deepEqual(publicationOutcome({status:'SUCCESS'}),{state:'unknown',verified:false});
 assert.equal(publicationOutcome({status:'live'}).verified,false);
});
test('live verification requires target-specific observed provider readback',()=>{
 const expectedTarget={org:'org',provider:'amazon',seller:'seller',marketplace:'US',sku:'sku'};
 const input={status:'live',expectedTarget,now:Date.parse('2026-10-18T00:00:30Z'),readBack:{target:expectedTarget,active:true,observedAt:'2026-10-18T00:00:00Z',providerReference:'receipt'}};
 assert.equal(publicationOutcome(input).state,'verified-live');
 assert.equal(publicationOutcome({...input,expectedTarget:{...expectedTarget,marketplace:'CA'}}).state,'unknown');
 assert.equal(publicationOutcome({...input,readBack:{...input.readBack,active:false}}).state,'unknown');
 assert.equal(publicationOutcome({...input,now:input.now+60000}).state,'unknown');
 assert.equal(publicationOutcome({...input,expectedTarget:{...expectedTarget,seller:'other'}}).state,'unknown');
});
test('manifests reject duplicate row IDs and oversized shards',()=>{
 assert.throws(()=>freezeSelection([{id:'a',revision:1},{id:'a',revision:1}],['a']),/identity/);
 const rows=Array.from({length:201},(_,i)=>({id:String(i),revision:1}));
 assert.throws(()=>freezeSelection(rows,rows.map(r=>r.id)),/shards/);
 assert.throws(()=>variantSignature({Color:'red',color:'blue'}),/normalized/);
});

test('money uses exact integer minor units and rejects fractional input',()=>{
 const input={fixedCostsMinor:29,feeRateBps:0,marginBps:0,currency:'USD',confirmed:true,model:'simplified-net-sale'};
 assert.equal(simplifiedPrice(input).amountMinor,29);
 assert.throws(()=>simplifiedPrice({...input,fixedCostsMinor:0.29}),/Invalid/);
 assert.equal(simplifiedPrice({...input,fixedCostsMinor:1,marginBps:3333}).amountMinor,2);
});
