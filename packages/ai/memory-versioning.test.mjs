import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {staffMigration,memoryVersioningMigration,createStaffHandler,retrieveCurrentMemory} from './workspace.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',task='00000000-0000-4000-8000-000000000004';
const p={organization_id:org,user_id:actor};
async function fixture(run){const db=new PGlite();try{await db.exec(staffMigration);await db.exec(memoryVersioningMigration);await db.exec('CREATE TABLE bt_tasks(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,revision integer DEFAULT 1);');await db.query('INSERT INTO bt_tasks(id,organization_id,actor_id) VALUES($1,$2,$3)',[task,org,actor]);const h=createStaffHandler({db,resolvePrincipal:async()=>p});await run({db,h});}finally{await db.close();}}
async function call(h,path,method,body){const response=await h(new Request('http://test/api/v1/memory'+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}));return {status:response.status,...await response.json()};}
async function retrieved(db){return db.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[org]);return retrieveCurrentMemory(tx,p);});}
test('memory corrections use server source revisions, CAS history and cascading deletion',()=>fixture(async({db,h})=>{
 const created=await call(h,'','POST',{content:'Initial source-backed note',sources:[`task:${task}`],source_versions:[{revision:999}]});assert.equal(created.status,201);const memory=created.data;assert.deepEqual(memory.source_versions,[{ref:`task:${task}`,revision:1}]);assert.equal((await retrieved(db)).length,1);
 const updated=await call(h,`/${memory.id}`,'PATCH',{revision:1,content:'Corrected source-backed note',sources:[`task:${task}`]});assert.equal(updated.status,200);assert.equal(updated.data.revision,2);
 assert.equal((await call(h,`/${memory.id}`,'PATCH',{revision:1,content:'Stale overwrite',sources:[`task:${task}`]})).status,409);
 const history=await call(h,`/${memory.id}/history`,'GET');assert.equal(history.status,200);assert.deepEqual(history.data.map(v=>v.memory_revision),[1,2]);assert.deepEqual(history.data.map(v=>v.content),['Initial source-backed note','Corrected source-backed note']);
 await call(h,`/${memory.id}`,'DELETE');assert.equal((await db.query('SELECT count(*) FROM bt_workspace_memory_history')).rows[0].count,0);assert.equal((await retrieved(db)).length,0);
}));
test('revoked source access and changed revisions exclude memory until an authorized correction',()=>fixture(async({db,h})=>{
 const memory=(await call(h,'','POST',{content:'Versioned',sources:[`task:${task}`]})).data;
 await db.query('UPDATE bt_tasks SET revision=2 WHERE id=$1',[task]);assert.equal((await retrieved(db)).length,0);assert.equal((await call(h,`/${memory.id}`,'PATCH',{revision:1,content:'Revalidated',sources:[`task:${task}`]})).status,200);assert.equal((await retrieved(db)).length,1);
 await db.query('UPDATE bt_tasks SET actor_id=$1 WHERE id=$2',[other,task]);assert.equal((await retrieved(db)).length,0);assert.equal((await call(h,`/${memory.id}`,'PATCH',{revision:2,content:'Forged access',sources:[`task:${task}`]})).status,422);assert.equal((await call(h,`/${memory.id}/history`,'GET')).data.length,2);
}));
test('other actors cannot read history, correct or delete memory and legacy memory is excluded',()=>fixture(async({db,h})=>{
 const memory=(await call(h,'','POST',{content:'Owned',sources:[`task:${task}`]})).data;
 const foreign=createStaffHandler({db,resolvePrincipal:async()=>({...p,user_id:other})});for(const [method,suffix,body] of [['GET','/history'],['PATCH','',{revision:1,content:'Foreign',sources:[`task:${task}`]}],['DELETE','']])assert.equal((await call(foreign,`/${memory.id}${suffix}`,method,body)).status,404);
 await db.query('UPDATE bt_workspace_memory SET source_versions=$1 WHERE id=$2',[JSON.stringify([]),memory.id]);assert.equal((await retrieved(db)).length,0);
 await db.exec('CREATE ROLE memory_reader NOSUPERUSER NOBYPASSRLS;GRANT SELECT ON bt_workspace_memory_history TO memory_reader;SET ROLE memory_reader;');await db.query("SELECT set_config('app.organization_id',$1,false)",[org]);await db.query("SELECT set_config('app.actor_id',$1,false)",[other]);assert.equal((await db.query('SELECT * FROM bt_workspace_memory_history')).rows.length,0);await db.query("SELECT set_config('app.actor_id',$1,false)",[actor]);assert.equal((await db.query('SELECT * FROM bt_workspace_memory_history')).rows.length,1);
}));
