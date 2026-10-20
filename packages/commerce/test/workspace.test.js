import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {workspaceMigration,createCommerceHandler} from '../src/workspace.js';
test('durable workspace revisions, tenant isolation, frozen publication and CSV reports',async()=>{
 const db=new PGlite();await db.exec('CREATE SCHEMA commerce');await db.exec(workspaceMigration);
 let tenant='one';const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:tenant,actor_id:'owner',scopes:['commerce:read','commerce:write']})});
 const request=async(path,method='GET',body)=>{const r=await handler(new Request('https://test/api/v1/'+path,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined}));return {status:r.status,body:await r.json()};};
 const product=await request('catalog/products','POST',{id:'p',fields:{title:'Socks'},variants:[{sku:'s',attributes:{size:'M'}}],theme:['size']});assert.equal(product.status,201);
 assert.equal((await request('catalog/products','PATCH',{id:'p',expected_revision:2,fields:{}})).status,409);
 assert.equal((await request('catalog/products')).body.items.length,1);tenant='two';assert.equal((await request('catalog/products')).body.items.length,0);tenant='one';
 assert.equal((await request('publishing','PATCH',{id:'x'})).status,405);
 assert.equal((await request('settlements','POST',{format:'csv',source:'fixture',csv:'id,observed_at,currency,amount_minor,receipt_type\na,2026-01-01T00:00:00Z,USD,10,sale'})).status,201);
 assert.equal((await request('settlements')).body.items[0].payload.mode,'read-only-report');
 assert.equal((await db.query('SELECT count(*) FROM commerce.workspace_history')).rows[0].count,2);await db.close();
});

test('reviewed publication binds exact source revision and trusted immutable approval',async()=>{
 const {readFile,readdir}=await import('node:fs/promises');const db=new PGlite();for(const file of (await readdir(new URL('../migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));await db.exec(workspaceMigration);
 await db.query("INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES('one','s','{}')");await db.query("INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES('one','s',1,'create','{}')");
 let trusted=false;const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:'one',actor_id:'owner',scopes:['commerce:read','commerce:write']}),createCentralIntent:async({intent})=>trusted?{central_intent_id:intent.id,central_digest:intent.digest,state:'awaiting-approval'}:null});
 const post=async(path,body)=>{const r=await handler(new Request('https://test/api/v1/'+path,{method:'POST',body:JSON.stringify(body)}));return {status:r.status,body:await r.json()};};
 const fact={value:'Source fact',factuality:'source',sourceRevision:1,sourceAsset:'s'};
 assert.equal((await post('catalog/drafts',{id:'d',fields:{title:fact,brand:fact,description:fact},source_refs:[{source_id:'s',revision:1}],target:{org:'one',provider:'amazon',seller:'seller',marketplace:'US',sku:'sku'}})).body.state,'ready');
 assert.equal((await post('catalog/review',{kind:'draft',id:'d',expected_revision:1,decision:'approve'})).status,200);
 assert.equal((await post('publishing',{draft_id:'d',action:'submit',expected_revision:2})).status,400);
 trusted=true;const intent=await post('publishing',{draft_id:'d',action:'submit',expected_revision:2});assert.equal(intent.status,201);assert.equal(intent.body.state,'awaiting-approval');
 assert.equal((await post('publishing',{draft_id:'d',action:'submit',expected_revision:2})).status,409);
 await db.query("UPDATE commerce.source_record SET revision=2,content='{}' WHERE tenant_id='one' AND source_id='s'");assert.equal((await post('publishing',{draft_id:'d',action:'submit',expected_revision:2})).status,400);
 await db.close();
});
