import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {BusinessRepository,createBusinessService} from '../src/index.js';
const principal={authenticated:true,tenantId:'a',actorId:'staff',scopes:['business:read','business:write'],productRights:['ai-staff']};
const hash=input=>createHash('sha256').update(JSON.stringify({input})).digest('hex');
const req=(path,sourceId,input)=>new Request('http://test/business/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceId,input})});
test('support resolve/reopen persists CAS revisions and provenance with exact fresh command grants and member checks',async()=>{
 const db=new PGlite();try{
 const repo=new BusinessRepository(db,()=>({tenantId:'a',actorId:'staff',capabilities:principal.scopes}));await repo.migrate();
 await db.query('CREATE TABLE support_grants(id text primary key,content_hash text)');let originalAllowed=true,memberActive=true;
 const grant=async(id,input)=>db.query('INSERT INTO support_grants VALUES($1,$2)',[id,hash(input)]);
 const service=(who=principal)=>createBusinessService({repository:p=>new BusinessRepository(db,()=>({tenantId:p.tenantId,actorId:p.actorId,capabilities:p.scopes})),resolvePrincipal:async()=>who,resolveSource:async(p,id,{contentHash})=>{const {rows}=await db.query('SELECT id FROM support_grants WHERE id=$1 AND content_hash=$2',[id,contentHash]);return rows.length?{id,authorized:true,revision:1,tenantId:p.tenantId,contentHash}:null;},resolveRecordSource:async(p,s)=>({...s,authorized:originalAllowed&&p.actorId==='staff',tenantId:p.tenantId}),resolveMember:async(p,id)=>({id,tenantId:p.tenantId,active:memberActive&&id==='agent'})});
 const initial={case:{id:'case',customerId:'c',orderId:'o'},orders:[{id:'o',customerId:'c',status:'delivered',asOf:'2026-10-19'}],policies:[{sourceId:'policy',asOf:'2026-10-19'}]};await grant('original',initial);
 let r=await service()(req('support','original',initial));assert.equal(r.status,201);const record=await r.json(),path=`support/${record.id}`;
 const resolution={expectedRevision:1,reason:'Customer confirmed issue addressed'};await grant('resolve-command',resolution);
 assert.equal((await service()(req(path+'/resolve','original',resolution))).status,403);
 r=await service()(req(path+'/resolve','resolve-command',resolution));assert.equal(r.status,201);const resolved=await r.json();assert.equal(resolved.payload.lifecycle,'resolved');assert.equal(resolved.revision,2);assert.equal(resolved.source.id,'original');assert.notEqual(resolved.digest,record.digest);
 assert.equal((await service()(req(path+'/resolve','resolve-command',resolution))).status,409);
 const reopen={expectedRevision:2,reason:'Customer reported recurrence'};await grant('reopen-command',reopen);originalAllowed=false;assert.equal((await service()(req(path+'/reopen','reopen-command',reopen))).status,403);originalAllowed=true;
 assert.equal((await service({...principal,actorId:'revoked'})(req(path+'/reopen','reopen-command',reopen))).status,403);
 assert.equal((await service({...principal,tenantId:'other'})(req(path+'/reopen','reopen-command',reopen))).status,404);
 r=await service()(req(path+'/reopen','reopen-command',reopen));assert.equal(r.status,201);assert.equal((await r.json()).payload.lifecycle,'draft');
 const assignment={expectedRevision:3,changes:{assignee:'agent'}};await grant('assign',assignment);memberActive=false;assert.equal((await service()(req(path+'/update','assign',assignment))).status,403);memberActive=true;assert.equal((await service()(req(path+'/update','assign',assignment))).status,201);
 const restored=await (await service()(new Request('http://test/business/'+path))).json();assert.equal(restored.revision,4);assert.equal(restored.payload.assignee,'agent');
 const state=await repo.read('workspace-state');const events=state.payload.snapshot.events;assert.equal(events.find(e=>e.event==='support.resolved').commandSource.id,'resolve-command');assert.equal(events.find(e=>e.event==='support.reopened').reason,reopen.reason);assert.equal((await repo.outbox()).every(e=>e.state==='held'),true);
 }finally{await db.close();}
});
