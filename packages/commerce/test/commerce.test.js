import test from 'node:test';
import assert from 'node:assert/strict';
import {variantSignature,validateVariants,readiness,regenerateFields,CatalogInbox,ListingReservations,duplicateDecision,batchCounts,freezeSelection,validateSelection,simplifiedPrice,csvCell} from '../src/index.js';

test('variant identity ignores attribute order/case but rejects duplicate children and invalid theme',()=>{
 assert.equal(variantSignature({color:' BLACK ',size:'M'}),variantSignature({size:'m',color:'black'}));
 assert.throws(()=>validateVariants([{sku:'a',attributes:{size:'M'}},{sku:'b',attributes:{size:'m'}}],['size']),/Duplicate variation/);
 assert.throws(()=>validateVariants([{sku:'a',attributes:{size:'M',color:'red'}}],['size']),/theme/);
 assert.throws(()=>validateVariants([{sku:'a',attributes:{size:'M'}},{sku:'a',attributes:{size:'L'}}],['size']),/SKU/);
});
test('required facts reject inferred confidence, whitespace and untraceable confirmation',()=>{
 const fields={brand:{value:'Brand',factuality:'inferred',confidence:1},fiber:{value:' '},price:{value:100,factuality:'confirmed'}};
 assert.deepEqual(readiness(fields,['brand','fiber','price']).map(x=>x.code),['UNSUPPORTED_FACT','MISSING_FACT','MISSING_PROVENANCE']);
 assert.deepEqual(readiness({brand:{value:'Brand',factuality:'source',sourceRevision:1,sourceAsset:'message:1'}},['brand']),[]);
});
test('regeneration only selected unconfirmed fields changes',()=>{
 const fields={brand:{value:'Mine',factuality:'confirmed'},title:{value:'Old'},other:{value:'keep'}};
 const next=regenerateFields(fields,{brand:{value:'Fake'},title:{value:'New'},other:{value:'changed'}},['brand','title']);
 assert.equal(next.brand.value,'Mine'); assert.equal(next.title.value,'New'); assert.equal(next.other.value,'keep'); assert.equal(fields.title.value,'Old');
});
const binding={tenant:'org1',installation:'bot1',chat:'chat1',supplier:'supplier1',verified:true};
const event={tenant:'org1',installation:'bot1',chat:'chat1',updateId:'1',contentHash:'hash1',albumId:'album1'};
test('intake tenant binding, exact replay and forward-content replay create only one candidate job',()=>{
 const inbox=new CatalogInbox(); assert.throws(()=>inbox.ingest(event,0),/Unbound/); inbox.bind(binding);
 assert.throws(()=>inbox.bind({...binding,tenant:'org2'}),/already bound/);
 assert.throws(()=>inbox.ingest({...event,tenant:'org2'},0),/Unbound/);
 assert.equal(inbox.ingest(event,0).createJob,true);
 assert.equal(inbox.ingest(event,1).replay,true);
 assert.equal(inbox.ingest({...event,updateId:'2'},2).createJob,false);
 assert.equal(inbox.settle(5002)[0].items.length,2);
});
test('album quiet period and late arrivals produce revision/review, never silently mutate approved source',()=>{
 const inbox=new CatalogInbox(); inbox.bind(binding); inbox.ingest(event,0);
 assert.equal(inbox.settle(4999)[0].state,'assembling'); assert.equal(inbox.settle(5000)[0].state,'finalized');
 const late=inbox.ingest({...event,updateId:'3',contentHash:'hash3'},6000);
 assert.equal(late.album.revision,2); assert.equal(late.album.reviewRequired,true); assert.equal(late.album.state,'assembling');
});
test('album maximum deadline finalizes even with continuous media',()=>{
 const inbox=new CatalogInbox(); inbox.bind(binding);
 for(let i=0;i<=30;i++) inbox.ingest({...event,updateId:String(i),contentHash:String(i)},i*1000);
 assert.equal(inbox.settle(30000)[0].state,'finalized');
});
const target={org:'org1',provider:'amazon',seller:'seller1',marketplace:'US',sku:'sku1'};
test('reservation races choose one logical intent; same intent replay is idempotent and targets isolate',async()=>{
 const repo=new ListingReservations(); const results=await Promise.all(Array.from({length:20},(_,i)=>Promise.resolve().then(()=>repo.reserve(target,`intent${i}`))));
 assert.equal(results.filter(r=>r.acquired).length,1); assert.equal(repo.reserve(target,'intent0').acquired,true);
 assert.equal(repo.reserve({...target,marketplace:'CA'},'intent1').acquired,true);
});
test('batch reservations are all-or-nothing and cannot evade collisions',()=>{
 const repo=new ListingReservations(); repo.reserve(target,'winner');
 assert.equal(repo.reserveBatch([{...target,sku:'new'},target],'loser').acquired,false);
 assert.equal(repo.reserve({...target,sku:'new'},'other').acquired,true);
 assert.throws(()=>repo.reserveBatch([target,target],'winner'),/Duplicate/);
});
test('semantic match always reviewable; existing target protects updates even for new variant claims',()=>{
 assert.equal(duplicateDecision({similarity:1}),'ambiguous-review');
 assert.equal(duplicateDecision({existingTarget:true,newVariant:true}),'existing-listing-review');
 assert.equal(duplicateDecision({newMarketplace:true}),'eligible-distinct-target');
});
test('exact selections reject source changes and payload tampering; unknown states remain unknown',()=>{
 const rows=[{id:'b',revision:1,state:'submitted'},{id:'a',revision:2,state:'verified-live'},{id:'c',revision:1,state:'provider-new-state'}];
 const snapshot=freezeSelection(rows,['b','a']); assert.equal(snapshot.items[0].id,'a'); assert.equal(validateSelection(snapshot,rows),true);
 assert.equal(validateSelection(snapshot,rows.map(r=>r.id==='a'?{...r,revision:3}:r)),false);
 snapshot.items[0].state='approved'; assert.equal(validateSelection(snapshot,rows),false);
 assert.deepEqual([batchCounts(rows).total,batchCounts(rows).unknown,batchCounts(rows)['verified-live']],[3,1,1]);
 assert.throws(()=>freezeSelection(rows,['a','a']),/Duplicate/);
});
test('pricing requires confirmed costs, bounded positive denominator and no promised real profit',()=>{
 const input={fixedCostsMinor:6000,feeRateBps:1000,marginBps:3000,currency:'USD',confirmed:true,model:'simplified-net-sale'};
 assert.equal(simplifiedPrice(input).amountMinor,10000); assert.equal(simplifiedPrice(input).estimated,true);
 for(const change of [{confirmed:false},{marginBps:9000},{fixedCostsMinor:NaN},{ceilingMinor:9000},{feeRateBps:-1}]) assert.throws(()=>simplifiedPrice({...input,...change}));
});
test('CSV neutralizes formula prefixes including whitespace and control characters',()=>{
 for(const value of ['=cmd()', '+1','\t@SUM(1)','\r-2']) assert.ok(csvCell(value).startsWith('"\''));
 assert.equal(csvCell('safe,"value"'),'"safe,""value"""');
});
