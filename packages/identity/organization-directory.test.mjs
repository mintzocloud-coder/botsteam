import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createIdentityDirectory,organizationDirectoryMigration} from './organization-directory.mjs';
const user='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
test('separate directory and tenant PostgreSQL recover pending activation with stable identity',async()=>{
 const identity=new PGlite(),tenant=new PGlite();try{
 await identity.exec('CREATE SCHEMA identity; CREATE TABLE identity."user"(id uuid PRIMARY KEY)');await identity.query('INSERT INTO identity."user" VALUES($1),($2)',[user,other]);await identity.exec(organizationDirectoryMigration);
 for(const path of ['../data/migrations/001_trust.sql','../data/migrations/002_membership_guards.sql','../platform/migration.sql'])await tenant.exec(await readFile(new URL(path,import.meta.url),'utf8'));
 let fail=true;const identityDb={transaction:fn=>identity.transaction(tx=>fn({query:async(sql,args)=>{if(fail&&sql.startsWith('UPDATE identity.organization_directory')){fail=false;throw Error('activation unavailable');}return tx.query(sql,args);}}))};
 const directory=createIdentityDirectory({identityDb,tenantDb:tenant});const input={userId:user,name:'Business',timezone:'Asia/Kolkata',idempotencyKey:'stable-key-123'};
 await assert.rejects(directory.createOrganization(input),/activation unavailable/);
 const pending=(await identity.query('SELECT * FROM identity.organization_directory')).rows[0];assert.equal(pending.state,'pending');assert.equal((await tenant.query('SELECT * FROM botsteam.organizations')).rows.length,1);assert.deepEqual(await directory.listOrganizations({userId:user}),[]);
 const created=await directory.createOrganization(input);assert.equal(created.id,pending.organization_id);assert.deepEqual(await directory.createOrganization(input),created);
 assert.equal((await tenant.query('SELECT * FROM botsteam.organizations')).rows.length,1);assert.equal((await tenant.query('SELECT * FROM botsteam.memberships')).rows[0].role,'owner');assert.equal((await tenant.query('SELECT * FROM botsteam.platform_records')).rows.length,2);
 assert.equal(await directory.defaultOrganization({userId:user}),created.id);assert.deepEqual(await directory.listOrganizations({userId:other}),[]);
 await assert.rejects(directory.createOrganization({...input,name:'Changed'}),/IDEMPOTENCY_CONFLICT/);
 const second=await directory.createOrganization({...input,userId:other});assert.notEqual(second.id,created.id);assert.equal((await directory.listOrganizations({userId:other})).length,1);
 await assert.rejects(directory.createOrganization({...input,timezone:'Invalid/Zone'}),/INVALID_ORGANIZATION_REQUEST/);
 }finally{await identity.close();await tenant.close();}
});
