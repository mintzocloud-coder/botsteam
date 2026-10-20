import {createVoiceAudioStore} from '../../packages/ai/voice-audio.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';import {createDevelopmentRuntime} from '../../services/api/development.mjs';
test('authenticated inspected audio is private, session-bound and provider transcript requires exact review',{timeout:60000},async()=>{
 const origin='http://localhost:4100',objects=new Map();let failPut=false;
 let entered,release;const providerEntered=new Promise(r=>{entered=r;}),providerGate=new Promise(r=>{release=r;});
 const media=Buffer.concat([Buffer.from([26,69,223,163]),Buffer.from('fixture-private-audio')]);
 const app=await createDevelopmentRuntime({baseURL:origin,secret:'voice-audio-fixture-secret-000000000000',fixtureAiStaff:true,voiceOptions:{maxConcurrent:1,audio:{encryptionKey:randomBytes(32),objectStore:{put:async(k,b)=>{objects.set(k,Buffer.from(b));if(failPut)throw Error('storage-private-failure');},get:async k=>objects.get(k)},inspectAudio:async({bytes,mime})=>{assert.deepEqual(bytes,media);return {clean:true,mime,durationMs:1000,evidenceLevel:'fixture'};}},transcribe:async({audio})=>{assert.deepEqual(audio.bytes,media);await app.db.query('SELECT 1');entered();await providerGate;return {transcript:'Review 2 items',confidence:.8};}}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${app.server.address().port}`;
 try{
 const signup=await fetch(base+'/api/auth/sign-up/email',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'Voice fixture',email:'voice@example.test',password:'Fixture-password-123456'})});assert.equal(signup.status,200);const headers={origin,'content-type':'application/json',cookie:signup.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
 const call=(path,body)=>fetch(base+'/api/v1/'+path,{method:body?'POST':'GET',headers,...body?{body:JSON.stringify(body)}:{}});
 assert.equal((await call('organizations',{name:'Voice org',timezone:'UTC'})).status,201);const thread=(await(await call('threads',{title:'Voice fixture'})).json()).data;
 const session=(await(await call('voice',{thread_id:thread.id,microphone_consent:true})).json()).data;
 const upload=(id,revision,consent=true)=>fetch(base+'/api/v1/voice/'+id+'/audio',{method:'POST',headers:{...headers,'content-type':'audio/webm','x-voice-revision':String(revision),'x-microphone-consent':String(consent)},body:media});
 assert.equal((await upload(session.id,1,false)).status,422);
 const uploaded=await upload(session.id,1);assert.equal(uploaded.status,200,await uploaded.clone().text());const asset=(await uploaded.json()).data;assert.equal(asset.evidence_level,'fixture');assert.equal(asset.session_revision,2);assert.equal([...objects.values()][0].includes(Buffer.from('fixture-private-audio')),false);
 assert.equal((await upload(session.id,1)).status,409);
 const pending=call('voice/'+session.id+'/recognize',{revision:2,audio_ref:asset.audio_ref});await providerEntered;assert.equal((await call('voice/'+session.id+'/recognize',{revision:2,audio_ref:asset.audio_ref})).status,429);release();const recognized=await pending;assert.equal(recognized.status,200,await recognized.clone().text());const draft=(await recognized.json()).data;assert.equal(draft.state,'draft');assert.ok(draft.ambiguities.includes('numeric-confirmation'));
 const confirmed=await call('voice/'+session.id+'/confirm',{revision:draft.revision,thread_revision:thread.revision,transcript:draft.transcript,confirm_transcript:true,confirm_ambiguities:true});assert.equal(confirmed.status,200,await confirmed.clone().text());assert.equal((await confirmed.json()).data.task.state,'queued');
 const second=(await(await call('voice',{thread_id:thread.id,microphone_consent:true})).json()).data;assert.equal((await call('voice/'+second.id+'/recognize',{revision:1,audio_ref:asset.audio_ref})).status,403);
 failPut=true;assert.equal((await upload(second.id,1)).status,500);assert.equal((await app.db.query("SELECT count(*)::int AS n FROM bt_voice_audio WHERE state='preparing'")).rows[0].n,1);
 const identity=(await(await call('session')).json()).data;let deleteFails=true;
 const cleanup=createVoiceAudioStore({db:app.db,now:()=>new Date(Date.now()+3601000),objectStore:{delete:async key=>{if(deleteFails)throw Error('fixture delete failure');objects.delete(key);}}});
 assert.deepEqual(await cleanup.cleanupExpired({organizationId:identity.organization_id}),{selected:2,purged:0,pending:2});assert.equal((await app.db.query("SELECT count(*)::int AS n FROM bt_voice_audio WHERE state='expired'")).rows[0].n,2);
 deleteFails=false;assert.deepEqual(await cleanup.cleanupExpired({organizationId:identity.organization_id}),{selected:2,purged:2,pending:0});assert.equal(objects.size,0);assert.equal((await app.db.query('SELECT count(*)::int AS n FROM bt_voice_sessions')).rows[0].n,2);assert.equal((await app.db.query('SELECT count(*)::int AS n FROM bt_workspace_messages')).rows[0].n,1);
 let settleInspector;const inspectorGate=new Promise(r=>{settleInspector=r;});
 const bounded=createVoiceAudioStore({db:app.db,encryptionKey:randomBytes(32),maxConcurrentUploads:1,operationTimeoutMs:5,objectStore:{put:async()=>assert.fail('late cancelled inspection must not upload'),get:async()=>Buffer.alloc(0)},inspectAudio:async({mime})=>{await inspectorGate;return {clean:true,mime,durationMs:1000,evidenceLevel:'fixture'};}});
 const uploadInput={sessionId:second.id,revision:1,microphoneConsent:true,mime:'audio/webm',bytes:media};
 await assert.rejects(bounded.upload(identity,uploadInput),e=>e.status===408);await assert.rejects(bounded.upload(identity,uploadInput),e=>e.status===429);settleInspector();await new Promise(r=>setImmediate(r));assert.equal((await app.db.query('SELECT count(*)::int AS n FROM bt_voice_audio')).rows[0].n,2);
 }finally{await new Promise(r=>app.server.close(r));await app.close();}
});
