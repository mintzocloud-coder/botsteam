import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {adminMigration} from './index.mjs';
import {createEvidenceRegistry} from './controls.mjs';

test('published read resolver verifies evidence, whitelists metadata and fails closed on revoked or tampered contracts',async()=>{
 const {createPublishedRegistryResolver}=await import('./published-registry.mjs');
 const db=new PGlite();await db.exec(adminMigration);
 try{
 const evidence=createEvidenceRegistry({db,authenticateVerifier:async()=>({id:'ci',trusted:true})});
 const put=async(kind,id,body)=>{const e=await evidence.record({kind,releaseId:id,release:body,verifierCredential:'server',proofDigest:'a'.repeat(64),passed:true,expiresAt:new Date(Date.now()+60000).toISOString()});await db.query("INSERT INTO botsteam_admin.resources(section,id,state,body,created_by,reviewer) VALUES($1,$2,'published',$3,'author','reviewer')",[`registry:${kind}`,id,JSON.stringify({...body,evidence:[e]})]);};
 await put('mcp','connector-release',{connectorId:'amazon',version:'2',name:'Amazon',regions:['NA'],credentialVaultRef:'vault://never-return'});
 await put('tools','tool-release',{toolId:'inventory.read',connectorId:'amazon',version:'3',scope:'inventory:read',operation:'inventory.read',schemaHash:'b'.repeat(64),policyReference:'policy://inventory',policyVersion:'7',tenantIds:['tenant-a'],risk:'marketplace-write',intentSchemaVersion:1,bounds:{maxItems:1},approvalTimeoutSeconds:300,internalVaultRef:'vault://never-return'});
 const r=createPublishedRegistryResolver({db});
 const list=await r.integrationRegistry({organizationId:'tenant-a'});assert.equal(list.length,1);assert.equal(list[0].tools[0].version,'3');assert.equal(JSON.stringify(list).includes('vault:'),false);
 assert.deepEqual(await createPublishedRegistryResolver({db,tenantEnablementLookup:async()=>false}).integrationRegistry({organizationId:'tenant-a'}),[]);
 assert.deepEqual(await createPublishedRegistryResolver({db,now:()=>new Date(Date.now()+120000)}).integrationRegistry({organizationId:'tenant-a'}),[]);
 assert.equal(await r.commerceContract({organizationId:'tenant-a',toolId:'missing',connectorId:'amazon',operation:'inventory.read'}),null);
 const contract=await r.commerceContract({organizationId:'tenant-a',toolId:'inventory.read',connectorId:'amazon',operation:'inventory.read'});assert.equal(contract.tool_version,'3');assert.equal(contract.connector_version,'2');assert.equal(contract.risk,'marketplace-write');
 assert.equal(await r.commerceContract({organizationId:'tenant-b',toolId:'inventory.read',connectorId:'amazon',operation:'inventory.read'}),null);
 await db.query("UPDATE botsteam_admin.resources SET body=jsonb_set(body,'{schemaHash}',to_jsonb($1::text)) WHERE id='tool-release'",['c'.repeat(64)]);
 assert.equal(await r.commerceContract({organizationId:'tenant-a',toolId:'inventory.read',connectorId:'amazon',operation:'inventory.read'}),null);
 await db.query("UPDATE botsteam_admin.resources SET state='revoked' WHERE id='connector-release'");assert.deepEqual(await r.integrationRegistry({organizationId:'tenant-a'}),[]);
 }finally{await db.close();}
});
