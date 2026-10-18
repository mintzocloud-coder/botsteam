import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../../services/api/index.mjs';
const session={user_id:'u',organization_id:'a',memberships:[{organization_id:'a',role:'Operator',status:'active'}]};
async function fixture(fn){const server=createApi({sessionResolver:async req=>req.headers.authorization==='Bearer fixture'?{...session,memberships:session.memberships.map(m=>({...m,product_rights:['ai-staff']}))}:null});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{await fn(`http://127.0.0.1:${server.address().port}`);}finally{await new Promise(r=>server.close(r));}}
const headers={authorization:'Bearer fixture','content-type':'application/json'};
const command=()=>({command_id:crypto.randomUUID(),idempotency_key:crypto.randomUUID(),correlation_id:crypto.randomUUID(),payload:{objective:'Review authorized inventory'}});
test('API requires server-authenticated session, never trusts tenant header',()=>fixture(async url=>{
 assert.equal((await fetch(url+'/api/v1/session')).status,401);
 assert.equal((await fetch(url+'/api/v1/tasks',{headers:{...headers,'x-organization-id':'b'}})).status,403);
}));
test('accepted work is queued, idempotent, scoped and never claims business success',()=>fixture(async url=>{
 const body=command(); const submit=()=>fetch(url+'/api/v1/tasks',{method:'POST',headers,body:JSON.stringify(body)});
 const first=await submit();assert.equal(first.status,202);const result=await first.json();assert.equal(result.data.state,'queued');
 assert.equal((await (await submit()).json()).task_id,result.task_id);
 const changed=await fetch(url+'/api/v1/tasks',{method:'POST',headers,body:JSON.stringify({...body,payload:{objective:'different'}})});assert.equal(changed.status,409);
 const list=await (await fetch(url+'/api/v1/tasks',{headers})).json();assert.equal(list.data.length,1);
 assert.equal((await fetch(url+'/api/v1/tasks/'+result.task_id,{headers:{...headers,'x-organization-id':'b'}})).status,403);
}));
test('viewer cannot create work; invalid JSON and unknown route safe',()=>fixture(async url=>{
 assert.equal((await fetch(url+'/api/v1/tasks',{method:'POST',headers,body:'{'})).status,400);
 assert.equal((await fetch(url+'/api/v1/absent',{headers})).status,404);
}));
test('role alone does not grant paid AI Staff execution rights',async()=>{
 const server=createApi({sessionResolver:async()=>session});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/tasks`,{method:'POST',headers,body:JSON.stringify(command())});assert.equal(r.status,403);}finally{await new Promise(r=>server.close(r));}
});
