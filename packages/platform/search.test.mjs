import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createPlatformHandler,platformMigration,platformAccountMigration} from './index.mjs';
import {staffMigration} from '../ai/workspace.mjs';
import {taskMigration} from '../../services/api/task-repository.mjs';
const workspaceMigration=readFileSync(new URL('../commerce/src/workspace.js',import.meta.url),'utf8').match(/export const workspaceMigration=`([^`]+)`;/)[1];
test('persisted search filters actor, tenant and source capability before returning bounded metadata',async()=>{
 const db=new PGlite();try{
 await db.exec(readFileSync(new URL('../data/migrations/001_trust.sql',import.meta.url),'utf8'));await db.exec(platformMigration);await db.exec(platformAccountMigration);await db.exec(taskMigration);await db.exec(staffMigration);await db.exec('CREATE SCHEMA commerce');await db.exec(workspaceMigration);
 const org=randomUUID(),otherOrg=randomUUID(),user=randomUUID(),otherUser=randomUUID();
 await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$3),($2,$2,$3)',[org,otherOrg,user]);
 await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$1,'member',$1)",[user,org]);
 const visible=[];
 for(const [tenant,actor,title]of [[org,user,'Needle own thread'],[org,otherUser,'Needle private thread'],[otherOrg,user,'Needle foreign thread']]){const id=randomUUID();await db.query('INSERT INTO bt_workspace_threads(id,organization_id,actor_id,title) VALUES($1,$2,$3,$4)',[id,tenant,actor,title]);if(tenant===org&&actor===user)visible.push(id);}
 for(const [tenant,actor]of [[org,user],[org,otherUser],[otherOrg,user]]){const command=randomUUID(),id=randomUUID();await db.query('INSERT INTO bt_task_commands(id,organization_id,actor_id,payload,correlation_id) VALUES($1,$2,$3,$4,$5)',[command,tenant,actor,JSON.stringify({secret:'never-return'}),randomUUID()]);await db.query("INSERT INTO bt_tasks(id,organization_id,actor_id,idempotency_key,command_hash,command_id,objective,state,result) VALUES($1,$2,$3,$6,'hash',$4,'Needle task','queued',$5)",[id,tenant,actor,command,JSON.stringify({secret:'never-return'}),id]);if(tenant===org&&actor===user)visible.push(id);}
 for(const tenant of [org,otherOrg]){const id=randomUUID();await db.query("INSERT INTO commerce.workspace_record(tenant_id,kind,id,state,payload) VALUES($1,'product',$2,'active',$3)",[tenant,id,JSON.stringify({fields:{title:'Needle product',description:'never-return'},supplier_token:'never-return'})]);if(tenant===org)visible.push(id);}
 let principal={organization_id:org,user_id:user,scopes:['commerce:read'],product_rights:['ai-staff']};const h=createPlatformHandler({db,resolvePrincipal:async()=>principal});
 const search=async()=>{const r=await h(new Request('https://test.invalid/api/v1/search?q=Needle'));assert.equal(r.status,200);return (await r.json()).data;};
 let result=await search();assert.deepEqual(result.results.map(r=>r.id).sort(),visible.sort());assert.equal(result.total,3);assert.equal(JSON.stringify(result).includes('never-return'),false);for(const r of result.results)assert.deepEqual(Object.keys(r).sort(),['id','kind','label','revision']);
 principal={...principal,scopes:[],product_rights:[]};assert.equal((await search()).total,0);
 principal={...principal,scopes:['commerce:read'],product_rights:['ai-staff']};
 for(let n=0;n<35;n++)await db.query('INSERT INTO bt_workspace_threads(id,organization_id,actor_id,title) VALUES($1,$2,$3,$4)',[randomUUID(),org,user,'Needle extra '+n]);assert.equal((await search()).results.length,30);
 }finally{await db.close();}
});
