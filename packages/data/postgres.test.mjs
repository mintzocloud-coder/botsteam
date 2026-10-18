import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const A='00000000-0000-0000-0000-000000000001',B='00000000-0000-0000-0000-000000000002';
test('actual PostgreSQL migration forces non-owner tenant RLS and composite FKs',async()=>{
 const db=new PGlite();try{
 await db.exec(await readFile(new URL('./migrations/001_trust.sql',import.meta.url),'utf8'));
 await db.exec(`INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES('${A}','${A}','${A}'),('${B}','${B}','${B}');
 INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,created_by) VALUES('${A}','${A}','amazon','seller-a','US','${A}'),('${B}','${B}','amazon','seller-b','IN','${B}');
 CREATE ROLE app_runtime NOSUPERUSER NOBYPASSRLS;
 GRANT USAGE ON SCHEMA botsteam TO app_runtime;
 GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA botsteam TO app_runtime;
 SET ROLE app_runtime;`);
 assert.equal((await db.query('SELECT * FROM botsteam.slots')).rows.length,0);
 await db.query("SELECT set_config('app.organization_id',$1,false)",[A]);
 assert.deepEqual((await db.query('SELECT verified_seller_id FROM botsteam.slots')).rows,[{verified_seller_id:'seller-a'}]);
 await assert.rejects(db.query(`INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,created_by) VALUES('00000000-0000-0000-0000-000000000003',$1,'amazon','bad','US',$1)`,[B]),/row-level security/);
 await assert.rejects(db.query(`INSERT INTO botsteam.intents(id,organization_id,slot_id,logical_effect_key,snapshot,canonical_bytes,digest,created_by) VALUES($1,$1,$2,'effect','{}','{}',$3,$1)`,[A,B,'a'.repeat(64)]),/foreign key/);
 await db.query(`INSERT INTO botsteam.intents(id,organization_id,slot_id,logical_effect_key,snapshot,canonical_bytes,digest,created_by) VALUES($1,$1,$1,'effect','{}','{}',$2,$1)`,[A,'a'.repeat(64)]);
 await assert.rejects(db.query("UPDATE botsteam.intents SET canonical_bytes='mutated'"),/immutable record/);
 const flags=(await db.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0];assert.deepEqual(flags,{rolsuper:false,rolbypassrls:false});
 await db.query("SELECT set_config('app.organization_id',$1,false)",[B]);assert.equal((await db.query('SELECT * FROM botsteam.intents')).rows.length,0);
 }finally{await db.close();}
});
test('PostgreSQL guarded reservations serialize available capacity',async()=>{const db=new PGlite();try{
 await db.exec(await readFile(new URL('./migrations/001_trust.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[A]);
 await db.query("INSERT INTO botsteam.usage_accounts(id,organization_id,component,capacity,created_by) VALUES($1,$1,'tokens',10,$1)",[A]);
 const reserve=()=>db.query('UPDATE botsteam.usage_accounts SET reserved=reserved+7,revision=revision+1 WHERE id=$1 AND capacity-spent-reserved>=7 RETURNING reserved',[A]);
 const outcomes=await Promise.all([reserve(),reserve()]);assert.equal(outcomes.filter(x=>x.rows.length===1).length,1);assert.equal((await db.query('SELECT reserved FROM botsteam.usage_accounts')).rows[0].reserved,7);
 await assert.rejects(db.query('UPDATE botsteam.usage_accounts SET reserved=11'),/check constraint/);
 }finally{await db.close();}});
test('durable reservation rejects replay and settles actual once',async()=>{
 const {reserveUsage,finishUsage}=await import('./index.mjs');const db=new PGlite();try{
 await db.exec(await readFile(new URL('./migrations/001_trust.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[A]);await db.query("INSERT INTO botsteam.usage_accounts(id,organization_id,component,capacity,created_by) VALUES($1,$1,'tokens',10,$1)",[A]);
 const base={organizationId:A,accountId:A,reservationKey:'request-1',actorId:A,eventId:B};await reserveUsage(db,{...base,amount:7n});await assert.rejects(reserveUsage(db,{...base,amount:1n}));
 assert.equal((await db.query('SELECT reserved FROM botsteam.usage_accounts')).rows[0].reserved,7);
 await assert.rejects(finishUsage(db,{...base,eventId:'00000000-0000-0000-0000-000000000003',actual:8n}));
 await finishUsage(db,{...base,eventId:'00000000-0000-0000-0000-000000000003',actual:5n});await assert.rejects(finishUsage(db,{...base,actual:5n}));
 assert.deepEqual((await db.query('SELECT spent,reserved FROM botsteam.usage_accounts')).rows,[{spent:5,reserved:0}]);
 }finally{await db.close();}
});
test('durable approval rechecks membership, freezes versions and consumes once',async()=>{
 const {recordApproval,consumeApproval,consumeApprovalInTransaction,validateApprovalInTransaction,withTenant}=await import('./index.mjs');const {freezeIntent}=await import('../policy/index.mjs');const db=new PGlite();try{
 await db.exec(await readFile(new URL('./migrations/001_trust.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[A]);
 await db.query("INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,created_by) VALUES($1,$1,'amazon','a','US',$1)",[A]);
 const frozen=freezeIntent({operation:'listing.create',policy_version:'1',digest_profile:'BT-APPROVAL-JCS-1',intent_schema_version:1,intent_id:A,manifest_id:'m',tool_id:'publish',tool_version:'1',tool_input_schema_hash:'abc',connector_version:'1',tenant:A,target:{slotId:A},sources:[],payload:{title:'ગુજરાતી'},bounds:{cost:'1'},expiry:'2030-01-01T00:00:00Z',expected_provider_state:null,manifest:[]});
 await db.query("INSERT INTO botsteam.intents(id,organization_id,slot_id,logical_effect_key,snapshot,canonical_bytes,digest,created_by) VALUES($1,$1,$1,'effect',$2,$3,$4,$1)",[A,JSON.stringify(frozen.snapshot),frozen.bytes,frozen.digest]);
 const args={organizationId:A,intentId:A,approverId:A,approvalId:B,nonce:'one',now:new Date('2029-01-01')};await assert.rejects(recordApproval(db,args),/denied/);
 await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$1,$1,'owner',$1)",[A]);await recordApproval(db,args);
 const execution={organizationId:A,approvalId:B,consumptionId:A,actorId:A,digest:frozen.digest,operation:'listing.create',policyVersion:'1',toolVersion:'1',connectorVersion:'1',schemaHash:'abc',toolPublished:true,authorizeEffect:async()=>true,now:new Date('2029-01-01')};await assert.rejects(consumeApproval(db,{...execution,toolVersion:'2'}));await assert.rejects(consumeApproval(db,{...execution,now:new Date('invalid')}));await db.query('UPDATE botsteam.memberships SET active=false');await assert.rejects(consumeApproval(db,execution),/authority denied/);await db.query('UPDATE botsteam.memberships SET active=true');await assert.rejects(consumeApproval(db,{...execution,authorizeEffect:async()=>false}),/authority denied/);await assert.rejects(withTenant(db,A,async c=>{assert.equal((await validateApprovalInTransaction(c,execution)).payload.title,'ગુજરાતી');await consumeApprovalInTransaction(c,execution);throw Error('simulated journal failure');}),/journal failure/);assert.equal((await db.query('SELECT count(*) FROM botsteam.approval_consumptions')).rows[0].count,0);assert.equal((await consumeApproval(db,execution)).payload.title,'ગુજરાતી');await assert.rejects(consumeApproval(db,execution));
 }finally{await db.close();}
});
test('last owner and immutable aggregate identities protected in PostgreSQL',async()=>{const db=new PGlite();try{for(const f of ['001_trust.sql','002_membership_guards.sql'])await db.exec(await readFile(new URL('./migrations/'+f,import.meta.url),'utf8'));await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$1)',[A]);await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$1,$1,'owner',$1)",[A]);await assert.rejects(db.query('DELETE FROM botsteam.memberships WHERE id=$1',[A]),/last active owner/);await assert.rejects(db.query("UPDATE botsteam.memberships SET role='member',revision=2"),/last active owner/);await assert.rejects(db.query('UPDATE botsteam.memberships SET user_id=$1',[B]),/immutable membership principal/);await assert.rejects(db.query('UPDATE botsteam.memberships SET role=role'),/revision/);await assert.rejects(db.query('UPDATE botsteam.memberships SET created_by=$1,revision=2',[B]),/immutable identity/);await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,'owner',$2)",[B,A]);await db.query("UPDATE botsteam.memberships SET role='member',revision=revision+1 WHERE id=$1",[A]);assert.equal((await db.query("SELECT count(*) FROM botsteam.memberships WHERE role='owner'")).rows[0].count,1);}finally{await db.close();}});
