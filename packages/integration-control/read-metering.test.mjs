import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
import {createMcpReadMetering,mcpReadMeteringMigration} from './read-metering.mjs';
test('MCP rolling quota persists, serializes reservations, rechecks authority, and retains failed/timeout obligations',async()=>{
 const db=new PGlite();try{
 await db.exec(readFileSync(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(mcpReadMeteringMigration);
 const organizationId=randomUUID(),other=randomUUID(),userId=randomUUID(),slotId=randomUUID();
 for(const id of [organizationId,other])await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[id,userId]);
 await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'member',$3)",[randomUUID(),organizationId,userId]);
 await db.query("INSERT INTO botsteam.slots(id,organization_id,provider,verified_seller_id,marketplace_id,assigned,created_by) VALUES($1,$2,'fixture','seller','market',true,$3)",[slotId,organizationId,userId]);
 let time=new Date('2026-10-19T12:00:59Z'),policy={active:true,hostedMcp:true,version:'v1',windowSeconds:60,maxCalls:2},policyCalls=0;
 const deps={db,clock:()=>time,resolvePolicy:async args=>{assert.ok(args.client);assert.equal(args.userId,userId);policyCalls++;return policy;}};
 const metadata=()=>({organizationId,userId,slotId,toolId:'read_inventory',toolVersion:'v1',invocationId:randomUUID()});
 const meter=createMcpReadMetering(deps),firstMeta=metadata(),first=await meter.reserve(firstMeta);assert.equal(first.allowed,true);assert.equal(first.organizationId,organizationId);assert.equal(first.invocationId,firstMeta.invocationId);
 await assert.rejects(meter.reserve(firstMeta),/unique|duplicate/i);
 time=new Date('2026-10-19T12:01:01Z');policy={...policy,version:'v2'};
 const raced=await Promise.allSettled(Array.from({length:5},()=>createMcpReadMetering(deps).reserve(metadata())));
 assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);assert.equal(raced.filter(r=>r.status==='rejected'&&r.reason.code==='mcp_read_quota_exhausted').length,4);
 const second=raced.find(r=>r.status==='fulfilled').value;
 assert.deepEqual(await meter.finish({organizationId,userId,invocationId:first.invocationId,status:'timeout',durationMs:2000}),{recorded:true});
 assert.deepEqual(await meter.finish({organizationId,userId,invocationId:first.invocationId,status:'observed',durationMs:1}),{recorded:false});
 await meter.finish({organizationId,userId,invocationId:second.invocationId,status:'failed'});
 await assert.rejects(createMcpReadMetering(deps).reserve(metadata()),/quota/);
 await assert.rejects(meter.finish({organizationId:other,userId,invocationId:first.invocationId,status:'observed'}),/denied/);
 await assert.rejects(meter.reserve({...metadata(),prompt:'PRIVATE'}),/fields/);
 await assert.rejects(meter.finish({organizationId,userId,invocationId:first.invocationId,status:'failed',error:'PRIVATE'}),/fields/);
 const stored=(await db.query('SELECT * FROM botsteam.mcp_read_invocations')).rows;assert.equal(stored.length,2);assert.equal(JSON.stringify(stored).includes('PRIVATE'),false);
 assert.equal((await db.query('SELECT sum(reserved_calls)::int AS n FROM botsteam.mcp_read_windows')).rows[0].n,2);
 await assert.rejects(db.query("UPDATE botsteam.mcp_read_outcomes SET status='observed'"),/immutable/);await assert.rejects(db.query('DELETE FROM botsteam.mcp_read_invocations'),/immutable/);
 time=new Date('2026-10-19T12:02:02Z');policy={...policy,hostedMcp:false};await assert.rejects(meter.reserve(metadata()),/policy/);
 policy={...policy,hostedMcp:true,maxCalls:undefined};await assert.rejects(meter.reserve(metadata()),/policy/);policy={...policy,maxCalls:2};await db.query('UPDATE botsteam.slots SET assigned=false WHERE id=$1',[slotId]);await assert.rejects(meter.reserve(metadata()),/slot/);await db.query('UPDATE botsteam.slots SET assigned=true WHERE id=$1',[slotId]);await db.query('UPDATE botsteam.memberships SET active=false WHERE organization_id=$1',[organizationId]);const before=policyCalls;await assert.rejects(meter.reserve(metadata()),/membership/);assert.equal(policyCalls,before);
 await db.query('UPDATE botsteam.memberships SET active=true WHERE organization_id=$1',[organizationId]);assert.equal((await meter.reserve(metadata())).allowed,true);
 await db.exec('CREATE ROLE metering_reader; GRANT USAGE ON SCHEMA botsteam TO metering_reader; GRANT SELECT ON botsteam.mcp_read_invocations,botsteam.mcp_read_outcomes,botsteam.mcp_read_windows TO metering_reader; SET ROLE metering_reader');
 await db.query("SELECT set_config('app.organization_id',$1,false)",[other]);assert.equal((await db.query('SELECT * FROM botsteam.mcp_read_invocations')).rows.length,0);await db.exec('RESET ROLE');
 }finally{await db.close();}
});
