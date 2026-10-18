/** Explicit non-production HTTP integration probe. No external accounts or APIs. */
import assert from 'node:assert/strict';
const origin=process.env.BOTSTEAM_TEST_WEB_ORIGIN??'http://localhost:4300';const u=new URL(origin);if(!['localhost','127.0.0.1'].includes(u.hostname))throw Error('Loopback fixture origin required');
let cookie='';
async function call(path,body){const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});const setters=r.headers.getSetCookie();if(setters.length)cookie=setters.map(s=>s.split(';')[0]).join('; ');let data;try{data=await r.json();}catch{data={invalidResponse:true};}return {status:r.status,data};}
const signup=await call('/api/auth/sign-up/email',{email:`cloud-${crypto.randomUUID()}@example.test`,name:'Cloud HTTP fixture',password:'fixture-long-password-123456'});assert.equal(signup.status,200,JSON.stringify(signup.data));assert.ok(cookie.includes('session_token'));assert.equal(signup.data.token,undefined);
const org=await call('/api/organizations',{name:'Cloud fixture only',timezone:'Asia/Kolkata'});assert.equal(org.status,201,JSON.stringify(org.data));
const session=await call('/api/session');assert.equal(session.status,200);assert.equal(session.data.data.organization_id,org.data.data.id);
const cmd={objective:'Prepare a fixture inventory review',command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:crypto.randomUUID()};const task=await call('/api/work',cmd);assert.equal(task.status,202,JSON.stringify(task.data));assert.equal(task.data.data.state,'queued');
const replay=await call('/api/work',cmd);assert.equal(replay.data.task_id,task.data.task_id);
const listed=await call('/api/work');assert.ok(listed.data.data.some(t=>t.id===task.data.task_id));const read=await call('/api/work/'+task.data.task_id);assert.equal(read.data.data.state,'queued');
assert.equal((await call('/api/auth/sign-out',{})).status,200);assert.equal((await call('/api/work')).status,401);
console.log(JSON.stringify({proof:'Next server proxy → official Better Auth → PostgreSQL → task API',environment:'loopback non-production fixture',checks:9,result:'passed',taskState:'queued',externalEffects:0}));
