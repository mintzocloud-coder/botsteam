import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {createCommerceHandler,workspaceMigration} from '../src/workspace.js';
test('generated drafts bind exact tenant source facts and trusted schema, and persist holds',async()=>{
 const db=new PGlite();try{
 for(const f of (await readdir(new URL('../migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../migrations/'+f,import.meta.url),'utf8'));await db.exec(workspaceMigration);
 for(const tenant of ['a','b']){const content=JSON.stringify({fields:{title:tenant==='a'?'Cotton shirt':'Other tenant',brand:'Acme',description:'Blue shirt'}});await db.query('INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES($1,$2,$3)',[tenant,'s',content]);await db.query("INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,1,'create',$3)",[tenant,'s',content]);}
 let schema={revision:'v1',required:['title','brand','description'],properties:{title:{type:'string'},brand:{type:'string'},description:{type:'string'}}};
 const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:'a',actor_id:'owner',scopes:['commerce:write']}),resolveListingSchema:async({principal,target})=>{assert.equal(principal.tenant_id,'a');assert.equal(target.org,'a');return schema;}});
 const post=async(body,path='catalog/drafts')=>{const response=await handler(new Request('https://test/api/v1/'+path,{method:'POST',body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const input={action:'generate',target:{org:'a',provider:'amazon',seller:'seller',marketplace:'US',sku:'shirt'},source_refs:[{source_id:'s',revision:1}],fields:{title:{value:'Invented'}}};
 const generated=await post({...input,id:'d'});assert.equal(generated.status,201);assert.equal(generated.body.state,'ready');assert.equal(generated.body.payload.fields.title.value,'Cotton shirt');assert.equal(generated.body.payload.fields.title.sourceRevision,1);
 schema=null;const held=await post({...input,id:'held'});assert.equal(held.body.state,'review');assert.equal(held.body.payload.issues[0].code,'SCHEMA_UNAVAILABLE');assert.equal((await post({kind:'draft',id:'held',expected_revision:1,decision:'approve'},'catalog/review')).status,400);
 assert.equal((await post({...input,id:'stale',source_refs:[{source_id:'s',revision:2}]})).status,400);
 schema={required:['title','material'],properties:{title:{type:'string'},material:{type:'string'}}};const missing=await post({...input,id:'missing'});assert.equal(missing.body.state,'review');assert.equal(missing.body.payload.issues[0].code,'MISSING_FACT');
 schema={required:['title','brand','description'],properties:{title:{type:'string',pattern:'^X'},brand:{type:'string'},description:{type:'string'}}};const unsupported=await post({...input,id:'unsupported'});assert.equal(unsupported.body.state,'review');assert.equal(unsupported.body.payload.issues[0].code,'UNSUPPORTED_SCHEMA');
 assert.equal((await post({...input,id:'foreign',target:{...input.target,org:'b'}})).status,400);
 assert.equal((await db.query("SELECT count(*) FROM commerce.workspace_history WHERE tenant_id='a' AND kind='draft'")).rows[0].count,4);
 }finally{await db.close();}
});

test('HTTP generation extracts only trusted exact UTF-16 spans and preserves raw SQL evidence',async()=>{
 const db=new PGlite();try{
 for(const f of (await readdir(new URL('../migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../migrations/'+f,import.meta.url),'utf8'));await db.exec(workspaceMigration);
 const raw={message_id:7,chat:{id:10},caption:'🧵 Cotton shirt\nAcme\nBlue shirt',fields:{title:'Forged raw field'}};
 await db.query('INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES($1,$2,$3)',['a','telegram',JSON.stringify(raw)]);
 await db.query("INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,1,'create',$3)",['a','telegram',JSON.stringify(raw)]);
 const mapField=value=>({path:['caption'],start:raw.caption.indexOf(value),end:raw.caption.indexOf(value)+value.length});
 let mapping={revision:'trusted-v1',fields:{title:mapField('🧵 Cotton shirt'),brand:mapField('Acme'),description:mapField('Blue shirt')}};
 const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:'a',actor_id:'owner',scopes:['commerce:write']}),resolveListingSchema:async()=>({revision:'schema1',required:['title','brand','description'],properties:{title:{type:'string'},brand:{type:'string'},description:{type:'string'}}}),resolveSourceFieldMapping:async({principal,target,source,tx})=>{assert.equal(principal.tenant_id,'a');assert.equal(target.org,'a');assert.deepEqual(source.content,raw);assert.equal(typeof tx.query,'function');source.content.caption='Resolver mutation';return mapping;}});
 let counter=0;const generate=async()=>{const response=await handler(new Request('https://test/api/v1/catalog/drafts',{method:'POST',body:JSON.stringify({id:'raw-'+counter++,action:'generate',target:{org:'a',provider:'amazon',seller:'seller',marketplace:'US',sku:'shirt'},source_refs:[{source_id:'telegram',revision:1}],mapping:{revision:'evil',fields:{title:{value:'Forged'}}},fields:{title:'Forged'}})}));assert.equal(response.status,201);return response.json();};
 const ready=await generate();assert.equal(ready.state,'ready');const fact=ready.payload.fields.title;assert.equal(fact.value,'🧵 Cotton shirt');assert.deepEqual(fact.sourcePath,['caption']);assert.equal(fact.sourceStart,0);assert.equal(fact.sourceEnd,15);assert.equal(fact.mappingRevision,'trusted-v1');assert.match(fact.sourceDigest,/^[a-f0-9]{64}$/);
 for(const bad of [null,{...mapping,transform:'trim'},{revision:'v2',fields:{title:{path:['caption'],start:1,end:15}}},{revision:'v2',fields:{title:{path:['caption'],start:0,end:999}}},{revision:'v2',fields:{title:{...mapField('Acme'),transform:'uppercase'}}},{revision:'v2',fields:{title:{path:['missing'],start:0,end:3}}}]){mapping=bad;const held=await generate();assert.equal(held.state,'review');assert.ok(held.payload.issues.some(i=>i.code.startsWith('SOURCE_MAPPING_')));assert.equal((await db.query('SELECT state FROM commerce.workspace_record WHERE tenant_id=$1 AND id=$2',['a',held.id])).rows[0].state,'review');}
 assert.deepEqual((await db.query('SELECT content FROM commerce.source_revision WHERE tenant_id=$1 AND source_id=$2',['a','telegram'])).rows[0].content,raw);
 assert.deepEqual((await db.query('SELECT content FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2',['a','telegram'])).rows[0].content,raw);
 }finally{await db.close();}
});
