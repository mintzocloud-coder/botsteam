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
