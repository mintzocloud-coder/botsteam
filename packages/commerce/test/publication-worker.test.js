import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {createPublicationWorker} from '../src/publication-worker.js';
import {workspaceMigration,createCommerceHandler} from '../src/workspace.js';
import {publicationQueueMigration} from '../src/publication-queue.js';
import {digest} from '../src/index.js';
import {freezeIntent} from '../../policy/index.mjs';
import {recordApproval} from '../../data/index.mjs';
import {ToolRegistry} from '../../../services/gateway/index.js';
const org='10000000-0000-4000-8000-000000000001',actor='10000000-0000-4000-8000-000000000002',approver='10000000-0000-4000-8000-000000000003',slot='10000000-0000-4000-8000-000000000004',intentId='10000000-0000-4000-8000-000000000005',approvalId='10000000-0000-4000-8000-000000000006';
function poolFor(db){let tail=Promise.resolve();return {async connect(){let release;const before=tail;tail=new Promise(r=>release=r);await before;return {query:(...args)=>db.query(...args),release};}};}
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());
 for(const file of ['../../data/migrations/001_trust.sql','../../../services/gateway/migrations/001_execution_journal.sql','../../../services/gateway/migrations/002_approval_binding.sql'])await db.exec(await readFile(new URL(file,import.meta.url),'utf8'));
 for(const file of (await readdir(new URL('../migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 await db.exec(workspaceMigration);await db.exec(publicationQueueMigration);
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[org,actor]);
 for(const [id,role] of [[actor,'owner'],[approver,'admin']])await db.query('INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,$3,$4)',[id,org,role,actor]);
 await db.query("INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,assigned,created_by) VALUES($1,$2,'fixture','seller','US',true,$3)",[slot,org,actor]);
 await db.query("INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES($1,'source','{}')",[org]);
 const target={org,provider:'fixture',seller:'seller',marketplace:'US',sku:'A'},listing={target,source_refs:[{source_id:'source',revision:1}],fields:{title:{value:'Example'}}};
 const intent={digest_profile:'BT-APPROVAL-JCS-1',intent_schema_version:1,intent_id:intentId,manifest_id:'m',tool_id:'publish',tool_version:'1',tool_input_schema_hash:'schema-1',connector_version:'fixture-1',tenant:org,target:{...target,slotId:slot},sources:listing.source_refs,payload:{draft_id:'draft',draft_revision:1,listing},bounds:{maxOperations:1},expiry:'2030-01-01T00:00:00Z',expected_provider_state:{status:'absent'},manifest:[{id:'draft',revision:1}],policy_version:'policy-1',operation:'marketplace.publish'};
 const frozen=freezeIntent(intent);
 await db.query('INSERT INTO botsteam.intents(id,organization_id,slot_id,logical_effect_key,snapshot,canonical_bytes,digest,created_by) VALUES($1,$2,$3,$1::uuid::text,$4,$5,$6,$7)',[intentId,org,slot,JSON.stringify(frozen.snapshot),frozen.bytes,frozen.digest,actor]);
 await recordApproval(db,{organizationId:org,intentId,approverId:approver,approvalId,nonce:'nonce',now:new Date('2026-10-18')});
 await db.query("INSERT INTO commerce.workspace_record(tenant_id,kind,id,state,payload) VALUES($1,'draft','draft','reviewed',$2),($1,'publication',$3,'awaiting-approval',$4)",[org,JSON.stringify(listing),intentId,JSON.stringify({draft_id:'draft',draft_revision:1,payload:listing,digest:digest(listing),central_intent_id:intentId,central_digest:frozen.digest})]);
 const registry=new ToolRegistry();registry.publish({id:'publish',version:'1',schemaVersion:'schema-1',connectorVersion:'fixture-1',operation:'marketplace.publish',risk:'write',provider:'fixture',inputSchema:{type:'object',required:['draft_id','draft_revision','listing'],properties:{draft_id:{type:'string'},draft_revision:{type:'integer'},listing:{type:'object'}},additionalProperties:false}});
 let calls=0,reads=0,allowed=true,adapterAvailable=true,throwDispatch=false,observation='matches';
 const worker=createPublicationWorker({db,pool:poolFor(db),registry,clock:()=>new Date('2026-10-18T00:00:30Z'),evaluateCurrentAuthority:async()=>({decision:allowed?'allow':'deny',policyVersion:'policy-1'}),resolveAdapter:async()=>adapterAvailable?{dispatch:async()=>{calls++;if(throwDispatch)throw Error('provider timeout');return {status:'live',readBack:{forged:true}};},observe:async()=>{reads++;return {status:observation,evidenceRef:'fixture:readback',readBack:{target,active:true,observedAt:'2026-10-18T00:00:30Z',providerReference:'fixture:independent'}};}}:null});
 return {db,worker,registry,calls:()=>calls,reads:()=>reads,setAllowed:v=>allowed=v,setAdapter:v=>adapterAvailable=v,setThrows:v=>throwDispatch=v,setObservation:v=>observation=v};
}
test('SQL relay consumes exact central approval once and independently verifies live target',async t=>{const f=await fixture(t);await f.worker.queue.enqueue({tenant:org,intentId});assert.equal((await f.db.query('SELECT count(*) FROM botsteam.approval_consumptions')).rows[0].count,0);const result=await f.worker.runOne({tenant:org});assert.equal(result.state,'verified-live');assert.equal(f.calls(),1);assert.equal(f.reads(),1);assert.equal((await f.db.query('SELECT state FROM botsteam_gateway.effects')).rows[0].state,'verified-observed');assert.equal((await f.db.query('SELECT count(*) FROM botsteam.approval_consumptions')).rows[0].count,1);assert.equal((await f.worker.runOne({tenant:org})).state,'idle');assert.equal(f.calls(),1);});
test('missing provider is held before claiming or consuming approval',async t=>{const f=await fixture(t);await f.worker.queue.enqueue({tenant:org,intentId});f.setAdapter(false);assert.equal((await f.worker.runOne({tenant:org})).state,'held');assert.equal((await f.db.query('SELECT state FROM commerce.publication_job')).rows[0].state,'queued');assert.equal(f.calls(),0);});
test('provider timeout persists unknown effect and restart never blindly retries',async t=>{const f=await fixture(t);await f.worker.queue.enqueue({tenant:org,intentId});f.setThrows(true);assert.equal((await f.worker.runOne({tenant:org})).state,'unknown');assert.equal((await f.db.query('SELECT state FROM botsteam_gateway.effects')).rows[0].state,'unknown-effect');assert.equal((await f.worker.runOne({tenant:org})).state,'idle');assert.equal(f.calls(),1);});
test('provider live acknowledgment cannot forge independent verification',async t=>{const f=await fixture(t);await f.worker.queue.enqueue({tenant:org,intentId});f.setObservation('ambiguous');assert.equal((await f.worker.runOne({tenant:org})).state,'unknown');assert.equal((await f.db.query('SELECT state FROM botsteam_gateway.effects')).rows[0].state,'unknown-effect');});
test('current actor, approver, schema, connection authority and source changes block queued dispatch',async t=>{
 for(const change of ['actor','approver','schema','authority','source'])await t.test(change,async t=>{const f=await fixture(t);await f.worker.queue.enqueue({tenant:org,intentId});if(change==='actor'||change==='approver')await f.db.query('UPDATE botsteam.memberships SET active=false WHERE user_id=$1',[change==='actor'?actor:approver]);if(change==='schema')f.registry.revoke('publish','1');if(change==='authority')f.setAllowed(false);if(change==='source')await f.db.query("UPDATE commerce.source_record SET revision=2 WHERE source_id='source'");if(change==='source')assert.equal((await f.worker.runOne({tenant:org})).state,'idle');else await assert.rejects(()=>f.worker.runOne({tenant:org}));assert.equal(f.calls(),0);assert.equal((await f.db.query('SELECT count(*) FROM botsteam.approval_consumptions')).rows[0].count,0);});
});

test('authenticated HTTP queue uses current exact approval, tenant scope and redacted status without dispatch',async t=>{
 const f=await fixture(t);let principal={tenant_id:org,actor_id:actor,scopes:['commerce:read','commerce:write']};
 const handler=createCommerceHandler({db:f.db,resolvePrincipal:async()=>principal,publicationQueue:f.worker.queue});
 const post=body=>handler(new Request('https://fixture/api/v1/publishing/queue',{method:'POST',body:JSON.stringify(body)}));
 const get=()=>handler(new Request('https://fixture/api/v1/publishing/queue?intent_id='+intentId));
 assert.equal((await get()).status,404);
 for(const body of [{intent_id:intentId,tenant_id:org},{intent_id:intentId,payload:{}},{intent_id:''}])assert.equal((await post(body)).status,400);
 principal={...principal,actor_id:approver};assert.equal((await post({intent_id:intentId})).status,400);
 principal={...principal,actor_id:actor};const first=await post({intent_id:intentId});assert.equal(first.status,202);const job=await first.json();
 const status=await get();assert.equal(status.status,200);assert.deepEqual(await status.json(),{job_id:job.job_id,intent_id:intentId,state:'queued',attempt:0,verified:false});
 const replay=await post({intent_id:intentId});assert.equal(replay.status,202);assert.equal((await replay.json()).replay,true);
 principal={...principal,tenant_id:'20000000-0000-4000-8000-000000000001'};assert.equal((await get()).status,404);assert.equal((await post({intent_id:intentId})).status,400);
 principal={tenant_id:org,actor_id:actor,scopes:['commerce:read']};assert.equal((await post({intent_id:intentId})).status,403);
 principal={...principal,scopes:['commerce:write']};assert.equal((await get()).status,403);
 principal={tenant_id:org,actor_id:actor,scopes:['commerce:read','commerce:write']};await f.db.query('UPDATE botsteam.memberships SET active=false WHERE user_id=$1',[approver]);assert.equal((await post({intent_id:intentId})).status,400);
 assert.equal(f.calls(),0);assert.equal((await f.db.query('SELECT count(*) FROM botsteam.approval_consumptions')).rows[0].count,0);
});
test('HTTP queue fails closed when no trusted queue is installed',async t=>{const f=await fixture(t);const handler=createCommerceHandler({db:f.db,resolvePrincipal:async()=>({tenant_id:org,actor_id:actor,scopes:['commerce:write']})});assert.equal((await handler(new Request('https://fixture/api/v1/publishing/queue',{method:'POST',body:JSON.stringify({intent_id:intentId})}))).status,503);});
