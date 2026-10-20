import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
import {createPlatformHandler,platformMigration} from './index.mjs';
const org='10000000-0000-4000-8000-000000000001',otherOrg='10000000-0000-4000-8000-000000000002',owner='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',id='30000000-0000-4000-8000-000000000001',privateId='30000000-0000-4000-8000-000000000002',foreignId='30000000-0000-4000-8000-000000000003';
test('notification list/detail/ack use authoritative revisions with tenant and recipient isolation',async()=>{const db=new PGlite();try{await db.exec(readFileSync(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(platformMigration);
for(const organization of [org,otherOrg])await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[organization,owner]);
await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,'viewer',$1)",[owner,org]);
for(const [rowId,organization,user]of [[id,org,owner],[privateId,org,other],[foreignId,otherOrg,owner]])await db.query("INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,'notification',$3,$4)",[rowId,organization,JSON.stringify({user_id:user,message:'An update is ready',read:false,id:'forged',revision:999}),owner]);
const handler=createPlatformHandler({db,resolvePrincipal:async()=>({user_id:owner,organization_id:org}),now:()=>new Date('2026-10-20T12:00:00Z')});const call=async(path,method='GET',body,origin)=>{const r=await handler(new Request('https://test.invalid/api/v1/notifications'+path,{method,...(body?{body:JSON.stringify(body)}:{}),...(origin?{headers:{origin}}:{})}));return [r.status,await r.json()];};
let [status,result]=await call('');assert.equal(status,200);assert.equal(result.data.length,1);assert.equal(result.data[0].id,id);assert.equal(result.data[0].revision,1);assert.equal(result.data[0].read_at,null);
[status,result]=await call('/'+id);assert.equal(status,200);assert.equal(result.entity_revision,1);assert.equal(result.data.id,id);assert.equal(result.data.revision,1);
for(const inaccessible of [privateId,foreignId,'bad-id']){[status,result]=await call('/'+inaccessible);assert.equal(status,404);assert.equal(result.error.code,'notification_unavailable');assert.equal((await call('/'+inaccessible,'PATCH',{revision:1,read:true}))[0],404);}
assert.equal((await call('/'+id,'PATCH',{revision:0,read:true}))[0],409);assert.equal((await call('/'+id,'PATCH',{revision:1,read:false}))[0],400);assert.equal((await call('/'+id,'PATCH',{revision:1,read:true},'https://evil.invalid'))[0],403);
[status,result]=await call('/'+id,'PATCH',{revision:1,read:true});assert.equal(status,200);assert.equal(result.data.revision,2);assert.equal(result.data.read_at,'2026-10-20T12:00:00.000Z');assert.equal(result.entity_revision,2);assert.equal((await call('/'+id))[1].data.read_at,result.data.read_at);
assert.equal((await call('/'+id,'PATCH',{revision:1,read:true}))[0],409);
// Existing web collection PATCH remains supported with the same revision guard.
[status,result]=await call('','PATCH',{id,revision:2,read:true});assert.equal(status,200);assert.equal(result.data.revision,3);
await db.query('UPDATE botsteam.memberships SET active=false WHERE user_id=$1',[owner]);assert.equal((await call('/'+id))[0],403);
}finally{await db.close();}});
