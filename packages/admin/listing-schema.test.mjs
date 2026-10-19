import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {adminMigration} from './index.mjs';
import {createEvidenceRegistry} from './controls.mjs';
import {createListingSchemaResolver} from './listing-schema.mjs';

test('listing schema hook requires exact published tenant target and independent current SQL proof',async()=>{
 const db=new PGlite();await db.exec(adminMigration);try{
 const now=new Date(),body={purpose:'marketplace-listing-schema',version:'v1',tenantIds:['org'],providerId:'amazon',marketplace:'US',category:'SHIRT',schema:{required:['title'],properties:{title:{type:'string'}}}};
 const input={principal:{tenant_id:'org'},target:{org:'org',provider:'amazon',marketplace:'US',category:'SHIRT'}};
 const resolver=createListingSchemaResolver({adminDb:db});assert.equal(await resolver(input),null);
 const put=async(id,{verifier='independent-ci',passed=true,expiresAt=new Date(now.getTime()+60000).toISOString(),release=body}={})=>{
 const proof=await createEvidenceRegistry({db,authenticateVerifier:async()=>({id:verifier,trusted:true})}).record({kind:'templates',releaseId:id,release,proofDigest:'a'.repeat(64),passed,expiresAt});
 await db.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES('registry:templates',$1,'published',$2,'author','reviewer')",[id,JSON.stringify({...release,evidence:[proof]})]);};
 await put('listing');const schema=await resolver(input);assert.deepEqual(schema.properties,body.schema.properties);assert.match(schema.revision,/listing/);schema.properties.title.type='number';assert.equal((await resolver(input)).properties.title.type,'string');
 for(const target of [{org:'other'},{provider:'flipkart'},{marketplace:'IN'},{category:'SHOES'},{category:undefined}])assert.equal(await resolver({...input,target:{...input.target,...target}}),null);
 assert.equal(await resolver({...input,principal:{tenant_id:'other'}}),null);
 assert.equal(await createListingSchemaResolver({adminDb:db,now:()=>new Date(now.getTime()+120000)})(input),null);
 await db.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE id='listing'");assert.equal(await resolver(input),null);
 await db.query("UPDATE botsteam_admin.resources SET state='published',body=jsonb_set(body,'{category}','\"SHOES\"') WHERE id='listing'");assert.equal(await resolver({...input,target:{...input.target,category:'SHOES'}}),null);
 await db.query("DELETE FROM botsteam_admin.resources WHERE id='listing'");
 await put('self-proof',{verifier:'reviewer'});assert.equal(await resolver(input),null);await db.query("DELETE FROM botsteam_admin.resources WHERE id='self-proof'");
 await put('failed',{passed:false});assert.equal(await resolver(input),null);await db.query("DELETE FROM botsteam_admin.resources WHERE id='failed'");
 await put('one');await put('two');assert.equal(await resolver(input),null);
 }finally{await db.close();}
});
