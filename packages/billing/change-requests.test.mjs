import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';import {PGlite} from '@electric-sql/pglite';import {createBillingChangeRequestsHandler,billingChangeRequestsMigration} from './index.mjs';
test('durable review requests bind exact current role, subscription, price and entitlement without applying a change',async()=>{
 const db=new PGlite();try{
 for(const path of ['../data/migrations/001_trust.sql','../data/migrations/002_membership_guards.sql','001_billing.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));await db.exec(billingChangeRequestsMigration);
 const org=randomUUID(),other=randomUUID(),actor=randomUUID(),sub=randomUUID(),rid=randomUUID();
 for(const id of [org,other])await db.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2)',[id,actor]);
 await db.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'owner',$3)",[randomUUID(),org,actor]);
 await db.query("INSERT INTO botsteam.subscriptions(id,organization_id,price_id,processor_account,external_subscription_id,state,created_by) VALUES($1,$2,'staff-growth-v1','fixture','sub','active',$3)",[sub,org,actor]);
 let principal={organization_id:org,user_id:actor};const handler=createBillingChangeRequestsHandler({db,resolvePrincipal:async()=>principal});
 const body={requestId:rid,subscriptionId:sub,expectedRevision:1,kind:'downgrade',targetPriceId:'staff-business-v1',reason:'Review lower plan'};
 const call=async(value,method=value?'POST':'GET')=>{const r=await handler(new Request('https://fixture/api/v1/billing/change-requests',{method,...(value?{headers:{'content-type':'application/json'},body:JSON.stringify(value)}:{})}));return {status:r.status,...await r.json()};};
 const saved=await call(body);assert.equal(saved.status,201);assert.equal(saved.data.state,'awaiting-review');assert.equal(saved.data.providerMutation,false);assert.equal(saved.data.scheduled,false);assert.equal(saved.data.snapshot.requestingRole,'owner');assert.deepEqual(saved.data.snapshot.entitlements.productRights,['ai-staff']);assert.equal((await call(body)).replayed,true);
 assert.equal((await call({...body,reason:'different'})).status,409);
 assert.equal((await call({...body,requestId:randomUUID(),expectedRevision:2})).status,409);
 assert.equal((await call({...body,requestId:randomUUID(),targetPriceId:'mcp-monthly-v1'})).status,422);
 assert.equal((await call({...body,requestId:randomUUID(),kind:'cancellation',targetPriceId:undefined})).status,201);
 await assert.rejects(db.query("UPDATE botsteam.billing_change_requests SET state='awaiting-review'"));
 await assert.rejects(db.query('DELETE FROM botsteam.billing_change_requests'));
 const current=(await db.query('SELECT price_id,state,revision,pending_price_id FROM botsteam.subscriptions WHERE id=$1',[sub])).rows[0];assert.equal(current.price_id,'staff-growth-v1');assert.equal(current.state,'active');assert.equal(Number(current.revision),1);assert.equal(current.pending_price_id,null);assert.equal((await db.query('SELECT count(*)::int AS n FROM botsteam.billing_events')).rows[0].n,0);
 const restarted=createBillingChangeRequestsHandler({db,resolvePrincipal:async()=>principal});assert.equal((await (await restarted(new Request('https://fixture/api/v1/billing/change-requests'))).json()).data.length,2);
 principal={...principal,organization_id:other};assert.equal((await call(body)).status,403);
 principal={organization_id:org,user_id:actor};await db.query("UPDATE botsteam.memberships SET role='viewer',revision=revision+1 WHERE organization_id=$1",[org]);assert.equal((await call(body)).status,403);assert.equal((await call()).status,403);
 }finally{await db.close();}
});
