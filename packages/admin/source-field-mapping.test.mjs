import test from 'node:test';
import assert from 'node:assert/strict';
import {createSourceFieldMappingResolver} from './source-field-mapping.mjs';
import {releaseDigest} from './controls.mjs';
import {digest} from '../commerce/src/index.js';
import {extractSourceFields} from '../commerce/src/source-field-extractor.js';
import {generateListingDraft} from '../commerce/src/listing-generator.js';
function fixture(album=false){
 const schema={purpose:'marketplace-listing-schema',version:'v1',tenantIds:['org'],providerId:'amazon',marketplace:'US',category:'SHIRT',schema:{required:['title'],properties:{title:{type:'string'}}},evidence:[{id:'schema-proof'}]};
 const member={source_id:'member',revision:1,content:{caption:'😀 Cotton shirt'}};
 const source=album?{source_id:'album',revision:1,content:{items:[{source_id:'member',source_revision:1}]}}:member;
 const body={purpose:'source-field-mapping',version:'v1',tenantIds:['org'],providerId:'amazon',marketplace:'US',category:'SHIRT',schemaRevision:JSON.stringify(['schema','v1',releaseDigest(schema)]),sourceRef:{sourceId:source.source_id,revision:1,digest:digest(source.content)},fields:{title:{path:album?['items',0,'caption']:['caption'],start:3,end:15}},evidence:[{id:'mapping-proof'}],...(album?{memberRefs:[{sourceId:'member',revision:1,digest:digest(member.content)}],groupingReview:{reviewId:'review',revision:1}}:{})};
 const rows=[{id:'schema',body:schema,created_by:'author',reviewer:'reviewer'},{id:'mapping',body,created_by:'author',reviewer:'reviewer'}];
 const proof=row=>({passed:true,kind:'templates',release_id:row.id,release_digest:releaseDigest(row.body),proof_digest:'a'.repeat(64),verifier_id:'independent',created_at:'2026-01-01',expires_at:'2027-01-01'});
 const proofs=new Map(rows.map(r=>[r.id+'-proof',proof(r)]));
 const adminDb={query:async(sql,args)=>({rows:sql.includes('resources')?rows:[proofs.get(args[0])]})};
 const review={revision:1,state:'confirmed',confirmed_by:'owner',proposed:[{sourceIds:['member']}],source_refs:[{sourceId:'member',revision:1}]};
 const tx={query:async sql=>({rows:sql.includes('grouping_review')?[review]:[member]})};
 const input={principal:{tenant_id:'org'},target:{org:'org',provider:'amazon',marketplace:'US',category:'SHIRT'},source,tx};
 return {body,rows,proofs,review,source,member,input,resolve:createSourceFieldMappingResolver({adminDb,now:()=>new Date('2026-10-20')})};
}
test('current independent SQL evidence and exact schema/source binding; literal UTF16 spans',async()=>{
 const f=fixture();let m=await f.resolve(f.input);assert.ok(m);assert.equal(extractSourceFields({source:f.source,mapping:m}).source.content.fields.title.value,'Cotton shirt');
 f.body.sourceRef.digest='0'.repeat(64);assert.equal(await f.resolve(f.input),null);f.body.sourceRef.digest=digest(f.source.content);
 f.body.schemaRevision='old';assert.equal(await f.resolve(f.input),null);f.body.schemaRevision=JSON.stringify(['schema','v1',releaseDigest(f.rows[0].body)]);
 f.proofs.get('mapping-proof').verifier_id='reviewer';assert.equal(await f.resolve(f.input),null);f.proofs.get('mapping-proof').verifier_id='independent';
 f.proofs.get('mapping-proof').expires_at='2026-01-01';assert.equal(await f.resolve(f.input),null);
 m={revision:'v',fields:{title:{path:['caption'],start:1,end:3}}};assert.equal(extractSourceFields({source:f.source,mapping:m}).issues[0].code,'SOURCE_MAPPING_INVALID');
});
test('album resolves immutable exact members only after confirmed single grouping; persists member provenance',async()=>{
 const f=fixture(true),mapping=await f.resolve(f.input);assert.ok(mapping);
 const projected=extractSourceFields({source:f.source,mapping});assert.equal(projected.source.content.fields.title.value,'Cotton shirt');
 const draft=generateListingDraft({target:f.input.target,sources:[projected.source],schema:{revision:'s',required:['title'],properties:{title:{type:'string'}}}});assert.deepEqual(draft.source_refs,[{source_id:'album',revision:1},{source_id:'member',revision:1}]);
 f.review.state='review';assert.equal(await f.resolve(f.input),null);f.review.state='confirmed';f.member.revision=2;assert.equal(await f.resolve(f.input),null);
});

test('SQL publications and HTTP album generation hold revoked mappings and stale member review',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {readFile,readdir}=await import('node:fs/promises');
 const {adminMigration}=await import('./index.mjs');
 const {createListingSchemaResolver}=await import('./listing-schema.mjs');
 const {createCommerceHandler,workspaceMigration}=await import('../commerce/src/workspace.js');
 const db=new PGlite(),adminDb=new PGlite();try{
 await adminDb.exec(adminMigration);
 for(const file of (await readdir(new URL('../commerce/migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../commerce/migrations/'+file,import.meta.url),'utf8'));
 await db.exec(workspaceMigration);
 const f=fixture(true);
 for(const row of f.rows)await adminDb.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES('registry:templates',$1,'published',$2,$3,$4)",[row.id,JSON.stringify(row.body),row.created_by,row.reviewer]);
 for(const [id,p]of f.proofs)await adminDb.query('INSERT INTO botsteam_admin.evidence(id,kind,release_id,release_digest,proof_digest,passed,verifier_id,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,p.kind,p.release_id,p.release_digest,p.proof_digest,p.passed,p.verifier_id,p.created_at,p.expires_at]);
 for(const s of [f.member,f.source]){await db.query('INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES($1,$2,$3)',['org',s.source_id,JSON.stringify(s.content)]);await db.query("INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,1,'create',$3)",['org',s.source_id,JSON.stringify(s.content)]);}
 await db.query("INSERT INTO commerce.grouping_review(tenant_id,review_id,state,proposed,evidence,source_refs,confirmed_by) VALUES('org','review','confirmed',$1,$2,$3,'owner')",[JSON.stringify(f.review.proposed),'["explicit-review"]',JSON.stringify(f.review.source_refs)]);
 const now=()=>new Date('2026-10-20');const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:'org',actor_id:'owner',scopes:['commerce:write']}),resolveListingSchema:createListingSchemaResolver({adminDb,now}),resolveSourceFieldMapping:createSourceFieldMappingResolver({adminDb,now})});
 const post=async(body,path='catalog/drafts')=>{const response=await handler(new Request('https://test/api/v1/'+path,{method:'POST',body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const input={action:'generate',target:{...f.input.target,seller:'seller',sku:'shirt'},source_refs:[{source_id:'album',revision:1}]};
 const ready=await post({...input,id:'ready'});assert.equal(ready.status,201);assert.equal(ready.body.state,'ready');assert.equal(ready.body.payload.fields.title.value,'Cotton shirt');assert.equal(ready.body.payload.source_refs.length,2);
 await adminDb.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE id='mapping'");const held=await post({...input,id:'held'});assert.equal(held.body.state,'review');assert.ok(held.body.payload.issues.some(i=>i.code==='SOURCE_MAPPING_UNAVAILABLE'));
 await db.query("UPDATE commerce.source_record SET revision=2 WHERE tenant_id='org' AND source_id='member'");
 assert.equal((await post({kind:'draft',id:'ready',expected_revision:1,decision:'approve'},'catalog/review')).status,400);
 assert.deepEqual((await db.query("SELECT content FROM commerce.source_revision WHERE tenant_id='org' AND source_id='member' AND revision=1")).rows[0].content,f.member.content);
 }finally{await db.close();await adminDb.close();}
});
