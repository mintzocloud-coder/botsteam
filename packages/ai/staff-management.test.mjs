import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {workforceMigration,createStaffManagementHandler} from './staff-management.mjs';
const org='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',task='00000000-0000-4000-8000-000000000004';
const policy={canGovernStaff:true,allowedTools:['catalog.read'],budgetLimit:6,capacityLimit:1};
const template={id:'catalog',version:'1',tools:['catalog.read'],budget:3,published:true,outputSchema:'catalog-report/v1'};
async function fixture(run){const db=new PGlite();try{await db.exec('CREATE TABLE bt_tasks(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,state text NOT NULL,evidence_refs jsonb NOT NULL,UNIQUE(organization_id,id));');await db.exec(workforceMigration);await db.query('INSERT INTO bt_tasks VALUES($1,$2,$3,$4,$5)',[task,org,actor,'queued',JSON.stringify(['source:1'])]);await run(db);}finally{await db.close();}}
const call=async(h,path,body,method='POST')=>{const r=await h(new Request(`http://test/api/v1/staff${path}`,{method,...(method==='POST'?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})}));return {status:r.status,...await r.json()};};
const handler=(db,extra={})=>createStaffManagementHandler({db,resolvePrincipal:async()=>({organization_id:org,user_id:actor}),resolvePolicy:async(_p,tx)=>{await tx.query('SELECT 1');return policy;},resolveRegistry:async()=>[template],validateContract:async()=>true,...extra});
test('activation persists, reuses actor specialist, enforces aggregate capacity, retires without erasing delegation',()=>fixture(async db=>{
 const h=handler(db),first=await call(h,'/activate',{template_id:'catalog',template_version:'1'});assert.equal(first.status,201);
 const reused=await call(handler(db),'/activate',{template_id:'catalog',template_version:'1'});assert.equal(reused.data.id,first.data.id);
 const foreign=handler(db,{resolvePrincipal:async()=>({organization_id:org,user_id:other})});assert.equal((await call(foreign,'',null,'GET')).data.length,0);assert.equal((await call(foreign,'/activate',{template_id:'catalog',template_version:'1'})).status,409);
 const c={objective:'Inspect catalog',templateVersion:'1',outputSchema:'catalog-report/v1',tools:['catalog.read'],evidenceRefs:['source:1'],budget:2,deadline:Date.now()+60000};
 const delegated=await call(h,`/${first.data.id}/delegations`,{task_id:task,contract:c});assert.equal(delegated.status,201);assert.equal(delegated.data.state,'proposed');assert.equal((await db.query('SELECT state FROM bt_tasks')).rows[0].state,'queued');
 assert.equal((await call(h,`/${first.data.id}/retire`,{})).status,200);assert.equal((await db.query('SELECT count(*) FROM bt_workforce_delegations')).rows[0].count,1);assert.equal((await call(h,`/${first.data.id}/delegations`,{task_id:task,contract:c})).status,409);
 assert.notEqual((await call(h,'/activate',{template_id:'catalog',template_version:'1'})).data.id,first.data.id);
}));
test('authority, published registry, evidence and typed schemas are enforced server side',()=>fixture(async db=>{
 const activate=h=>call(h,'/activate',{template_id:'catalog',template_version:'1',published:true,budgetLimit:999});
 assert.equal((await activate(handler(db,{resolvePolicy:async()=>null}))).status,403);
 assert.equal((await activate(handler(db,{resolveRegistry:async()=>[{...template,published:false}]}))).status,403);
 assert.equal((await activate(handler(db,{resolvePolicy:async()=>({...policy,allowedTools:[]})}))).status,403);
 const h=handler(db),staff=(await activate(h)).data;
 const c={objective:'Inspect',templateVersion:'1',outputSchema:'catalog-report/v1',tools:['catalog.read'],evidenceRefs:['private:2'],budget:2,deadline:Date.now()+60000};
 assert.equal((await call(h,`/${staff.id}/delegations`,{task_id:task,contract:c})).status,422);
 assert.equal((await call(h,`/${staff.id}/delegations`,{task_id:task,contract:{...c,evidenceRefs:['source:1'],outputSchema:'invented'}})).status,422);
 assert.equal((await call(handler(db,{validateContract:undefined}),`/${staff.id}/delegations`,{task_id:task,contract:{...c,evidenceRefs:['source:1']}})).status,422);
 assert.equal((await db.query('SELECT count(*) FROM bt_workforce_delegations')).rows[0].count,0);
}));
