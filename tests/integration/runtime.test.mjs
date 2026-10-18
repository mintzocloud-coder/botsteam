import {test} from 'node:test';import assert from 'node:assert/strict';import {createDevelopmentRuntime} from '../../services/api/development.mjs';
test('official auth cookie creates organization and durable task, revocation stops further work', {timeout:60000},async()=>{
 const app=await createDevelopmentRuntime({baseURL:'http://localhost:4100',secret:'fixture-only-identity-secret-000000000000',fixtureAiStaff:true});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${app.server.address().port}`;
 try{const signup=await fetch(url+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost:4100'},body:JSON.stringify({email:'runtime@example.test',name:'Runtime fixture',password:'fixture-password-123456'})});assert.equal(signup.status,200);const cookies=signup.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');assert.ok(cookies.includes('session_token'));
 const headers={'content-type':'application/json',cookie:cookies,origin:'http://localhost:4100'};
 const org=await fetch(url+'/api/v1/organizations',{method:'POST',headers,body:JSON.stringify({name:'Fixture business',timezone:'Asia/Kolkata'})});assert.equal(org.status,201);const organization=(await org.json()).data;
 const session=await (await fetch(url+'/api/v1/session',{headers})).json();assert.equal(session.data.organization_id,organization.id);assert.equal(session.data.role,'Owner');
 const command={command_id:crypto.randomUUID(),correlation_id:crypto.randomUUID(),idempotency_key:crypto.randomUUID(),payload:{objective:'Review fixture inventory'}};
 const submitted=await fetch(url+'/api/v1/tasks',{method:'POST',headers,body:JSON.stringify(command)});assert.equal(submitted.status,202);const task=await submitted.json();assert.equal(task.data.state,'queued');
 assert.equal((await (await fetch(url+'/api/v1/tasks/'+task.task_id,{headers})).json()).data.id,task.task_id);
 assert.equal((await fetch(url+'/api/v1/tasks',{headers:{...headers,'x-organization-id':crypto.randomUUID()}})).status,401);
 await fetch(url+'/api/auth/sign-out',{method:'POST',headers,body:'{}'});assert.equal((await fetch(url+'/api/v1/tasks',{headers})).status,401);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
