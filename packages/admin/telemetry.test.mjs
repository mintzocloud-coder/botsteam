import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';
import {adminMigration,createAdminHandler} from './index.mjs';import {createAdminTelemetryLookup} from './telemetry.mjs';import {observabilityMigration,appendTelemetryObservation} from '../observability/index.mjs';
const org='00000000-0000-4000-8000-000000000001';
test('admin HTTP telemetry reads real aggregates and rechecks explicit current grants',async()=>{
 const customer=new PGlite(),admin=new PGlite();try{
 await customer.exec(await readFile(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await customer.exec(observabilityMigration);await admin.exec(adminMigration);
 await customer.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[org]);
 await appendTelemetryObservation(customer,{organizationId:org,observation:{kind:'span',requestId:org,status:'ok',durationMs:17,estimated:false}});
 await admin.query("INSERT INTO botsteam_admin.grants VALUES('operator','botsteam-super-admin',true,'[\"operations:read\"]')");
 const handle=createAdminHandler({db:admin,resolveAdminPrincipal:async()=>({userId:'operator',audience:'botsteam-super-admin'}),telemetryLookup:createAdminTelemetryLookup({customerDb:customer,clock:()=>new Date(Date.now()+1000)})});
 const get=query=>handle(new Request('https://app.test/api/v1/admin/operations/telemetry?'+query));
 assert.equal((await get('organizationId='+org)).status,403);
 await admin.query("UPDATE botsteam_admin.grants SET permissions='[\"operations:read\",\"operations:telemetry:read\"]'");
 const response=await get('organizationId='+org);assert.equal(response.status,200);const body=await response.json();assert.equal(body.telemetry.groups[0].duration_ms,'17');assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal((await get('organizationId='+org+'&prompt=private')).status,422);assert.equal((await get('organizationId='+org+'&organizationId='+org)).status,422);
 await admin.query('UPDATE botsteam_admin.grants SET active=false');assert.equal((await get('organizationId='+org)).status,403);
 }finally{await customer.close();await admin.close();}
});
