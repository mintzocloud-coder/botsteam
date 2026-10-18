import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {SqlCommerceRepository} from '../src/sql-repository.js';

async function database() { const db=new PGlite(); await db.exec(await readFile(new URL('../migrations/001_commerce.sql',import.meta.url),'utf8')); return db; }
test('SQL unique target keys resolve parallel intents and preserve tenant boundaries',async()=>{
 const db=await database(); try {
 const repo=new SqlCommerceRepository(db); const target={org:'a',provider:'amazon',seller:'seller',marketplace:'US',sku:'sku'};
 const results=await Promise.all(Array.from({length:12},(_,i)=>repo.reserve(target,'intent'+i)));
 assert.equal(results.filter(r=>r.acquired).length,1); assert.equal((await repo.reserve(target,'intent0')).acquired,true);
 assert.equal((await repo.reserve({...target,org:'b'},'intent1')).acquired,true);
 } finally {await db.close();}
});
test('SQL source revisions invalidate only referencing pending approvals and enforce stale writes',async()=>{
 const db=await database(); try {
 await db.exec(`INSERT INTO commerce.source_record VALUES ('a','source',1,'{}'),('b','source',1,'{}');
 INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES('a','source',1,'create','{}'),('b','source',1,'create','{}');
 INSERT INTO commerce.draft VALUES('a','draft',1,'approved','{}'),('b','draft',1,'approved','{}');
 INSERT INTO commerce.draft_source VALUES('a','draft','source',1),('b','draft','source',1);
 INSERT INTO commerce.approval_reference VALUES('a','approval','draft',1,'approved'),('a','executed','draft',1,'executed'),('b','approval','draft',1,'approved');`);
 const repo=new SqlCommerceRepository(db);
 assert.equal((await repo.reviseSource({tenant:'a',sourceId:'source',expectedRevision:1,kind:'late-media',content:{late:true}})).revision,2);
 assert.deepEqual((await db.query(`SELECT tenant_id,approval_id,state FROM commerce.approval_reference ORDER BY tenant_id,approval_id`)).rows,[{tenant_id:'a',approval_id:'approval',state:'invalidated'},{tenant_id:'a',approval_id:'executed',state:'executed'},{tenant_id:'b',approval_id:'approval',state:'approved'}]);
 assert.equal((await db.query(`SELECT state FROM commerce.draft WHERE tenant_id='a'`)).rows[0].state,'review');
 await assert.rejects(()=>repo.reviseSource({tenant:'a',sourceId:'source',expectedRevision:1,kind:'edit',content:{}}),/Stale/);
 assert.equal((await db.query(`SELECT count(*) AS n FROM commerce.source_revision WHERE tenant_id='a'`)).rows[0].n,2);
 await assert.rejects(()=>db.exec(`UPDATE commerce.source_record SET content='{"silent":true}' WHERE tenant_id='a'`),/next revision/);
 await assert.rejects(()=>db.exec(`UPDATE commerce.source_revision SET content='{"tamper":true}' WHERE tenant_id='a'`),/append only/);
 await assert.rejects(()=>db.exec(`DELETE FROM commerce.source_revision WHERE tenant_id='a' AND revision=2`),/append only/);
 } finally {await db.close();}
});
test('SQL inbox refuses duplicate update revisions and cross-tenant source bindings',async()=>{
 const db=await database(); try {
 await db.exec(`INSERT INTO commerce.source_binding VALUES('a','bot','chat','supplier');
 INSERT INTO commerce.source_record VALUES('a','source',1,'{}');
 INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES('a','source',1,'create','{}');
 INSERT INTO commerce.inbox VALUES('a','bot','chat','update',1,'source',1,'{}');`);
 await assert.rejects(()=>db.exec(`INSERT INTO commerce.inbox VALUES('a','bot','chat','update',1,'source',1,'{}')`));
 await assert.rejects(()=>db.exec(`INSERT INTO commerce.inbox VALUES('b','bot','chat','update2',1,'source',1,'{}')`));
 await db.exec(`INSERT INTO commerce.inbox VALUES('a','bot','chat','update',2,'source',1,'{}')`);
 assert.equal((await db.query('SELECT count(*) AS n FROM commerce.inbox')).rows[0].n,2);
 } finally {await db.close();}
});

test('SQL RLS fails closed without tenant and isolates non-superuser reads/writes',async()=>{
 const db=await database(); try {
 await db.exec(`INSERT INTO commerce.source_record VALUES('a','source',1,'{}'),('b','source',1,'{}');
 CREATE ROLE commerce_app; GRANT USAGE ON SCHEMA commerce TO commerce_app;
 GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA commerce TO commerce_app;
 SET ROLE commerce_app;`);
 assert.equal((await db.query('SELECT * FROM commerce.source_record')).rows.length,0);
 await db.query(`SELECT set_config('app.tenant_id','a',false)`);
 assert.deepEqual((await db.query('SELECT tenant_id FROM commerce.source_record')).rows,[{tenant_id:'a'}]);
 await assert.rejects(()=>db.exec(`INSERT INTO commerce.source_record VALUES('b','forbidden',1,'{}')`));
 await db.exec(`INSERT INTO commerce.source_record VALUES('a','allowed',1,'{}')`);
 assert.equal((await db.query(`UPDATE commerce.source_record SET content='{"bad":true}' WHERE tenant_id='b' RETURNING *`)).rows.length,0);
 } finally {await db.close();}
});
