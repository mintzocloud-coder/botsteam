import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createVerifiedSlotBinder,loadCurrentAccountSlots,connectionSlotsMigration} from './slots.mjs';
const org='00000000-0000-4000-8000-000000000001', conn='00000000-0000-4000-8000-000000000002';
test('current verified identities bind once, obey capacity, and revoke immediately',async()=>{
 const db=new PGlite();try{
 for(const f of ['../data/migrations/001_trust.sql','../data/migrations/002_membership_guards.sql','./001_integrations.sql'])await db.exec(await readFile(new URL(f,import.meta.url),'utf8'));
 await db.exec(connectionSlotsMigration);
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[org]);
 const proof={evidence_level:'live-read',seller_id:'seller',marketplace_id:'US'};
 await db.query("INSERT INTO botsteam.integration_connections(id,organization_id,integration_id,region,seller_id,marketplace_id,state,evidence,created_by) VALUES($1,$2::uuid,'amazon','NA','seller','US','connected',$3,$2::text)",[conn,org,JSON.stringify(proof)]);
 const input={client:db,organization_id:org,actor_id:org,connection_id:conn,integration_id:'amazon',seller_id:'seller',marketplace_id:'US',proof};
 let capacity=0;const bind=createVerifiedSlotBinder({loadEntitlements:async c=>{assert.equal(c,db);return {sharedSlotCapacity:capacity};}});
 await assert.rejects(bind(input),/slot_capacity_exhausted/);capacity=1;
 const first=await bind(input);assert.equal((await bind(input)).id,first.id);
 await assert.rejects(bind({...input,proof:{...proof,evidence_level:'fixture'}}),/verified_connection_required/);
 await assert.rejects(db.query('UPDATE botsteam.integration_connection_slots SET slot_id=$1',[org]),/immutable record/);
 await db.query("UPDATE botsteam.integration_connections SET state='revoked' WHERE id=$1",[conn]);
 assert.deepEqual(await loadCurrentAccountSlots({client:db,organization_id:org,account_ids:[conn]}),[]);
 }finally{await db.close();}
});
