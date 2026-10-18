import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {TelegramIntake,telegramWebhook,TelegramBotApi,verifyWebhookSecret} from '../src/telegram.js';
async function setup() {const db=new PGlite();for(const file of ['001_commerce.sql','002_telegram.sql','003_albums.sql','004_album_duplicates.sql']) await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));return db;}
const principal={tenant:'org',id:'user'},installation='bot';
test('nonce requires authenticated permission; expires, binds observed private identity and is one-use',async()=>{
 const db=await setup();try {
 let now=100;const intake=new TelegramIntake({db,clock:()=>now,authorize:async p=>p.id==='user'});
 await assert.rejects(()=>intake.issueLink({principal:{tenant:'org',id:'wrong'},installation,supplier:'s'}),/authorization/);
 const link=await intake.issueLink({principal,installation,supplier:'s'});
 const update={update_id:1,message:{message_id:1,chat:{id:42,type:'private'},from:{id:42},text:'/start '+link.token}};
 assert.equal((await intake.accept(installation,update)).linked,true);
 assert.equal((await intake.accept(installation,update)).replay,true);
 await assert.rejects(()=>intake.accept(installation,{...update,update_id:2}),/consumed/);
 const expired=await intake.issueLink({principal,installation,supplier:'s'});now+=600001;
 await assert.rejects(()=>intake.accept(installation,{...update,message:{...update.message,text:'/start '+expired.token}}),/expired/);
 assert.equal((await db.query('SELECT tenant_id FROM commerce.source_binding')).rows[0].tenant_id,'org');
 }finally{await db.close();}
});
test('loopback webhook ACK follows durable SQL commit, duplicates no jobs, edits create revisions',async()=>{
 const db=await setup();let server;try {
 const intake=new TelegramIntake({db,authorize:async()=>true});const link=await intake.issueLink({principal,installation,supplier:'supplier'});
 await intake.accept(installation,{update_id:1,message:{message_id:1,chat:{id:42,type:'private'},from:{id:42},text:'/start '+link.token}});
 server=createServer(telegramWebhook({intake,installations:{bot:'secret'}}));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}/webhooks/telegram/bot`;
 const send=(body,secret='secret')=>fetch(url,{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify(body)});
 const message={message_id:9,chat:{id:42,type:'private'},from:{id:42},date:100,text:'Cotton source'};
 assert.equal((await send({update_id:2,message},'bad')).status,403);
 assert.equal((await send({update_id:2,message})).status,200);
 assert.equal((await db.query('SELECT count(*) AS n FROM commerce.inbox')).rows[0].n,1);
 assert.equal((await send({update_id:2,message})).status,200);
 assert.equal((await send({update_id:3,message:{...message,message_id:10}})).status,200);
 assert.equal((await db.query('SELECT count(*) AS n FROM commerce.intake_job')).rows[0].n,1);
 assert.equal((await send({update_id:4,edited_message:{...message,edit_date:200,text:'Corrected source'}})).status,200);
 assert.equal((await db.query(`SELECT max(revision) AS n FROM commerce.source_revision`)).rows[0].n,2);
 assert.equal((await send({update_id:6,edited_message:{...message,edit_date:150,text:'Old correction arriving late'}})).status,200);
 assert.equal((await db.query(`SELECT max(revision) AS n FROM commerce.source_revision`)).rows[0].n,2);
 assert.equal((await send({update_id:5,message:{...message,chat:{id:999}}})).status,503);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.close();}
});
test('failed durable commit never gets success ACK',async()=>{
 const server=createServer(telegramWebhook({intake:{accept:async()=>{throw new Error('DB unavailable');}},installations:{bot:'secret'}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{
 const response=await fetch(`http://127.0.0.1:${server.address().port}/webhooks/telegram/bot`,{method:'POST',headers:{'x-telegram-bot-api-secret-token':'secret'},body:'{}'});assert.equal(response.status,503);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('Bot API is injected, fixed-origin/no redirects, oversize/path rejection and quarantine output',async()=>{
 assert.equal(verifyWebhookSecret('secret','secret'),true);assert.equal(verifyWebhookSecret('short','secret'),false);
 const calls=[];const api=new TelegramBotApi({token:'123:fake',fetch:async(url,options)=>{calls.push({url,options});return url.endsWith('/getFile')?new Response(JSON.stringify({ok:true,result:{file_path:'photos/a.jpg',file_size:3}})):new Response(Buffer.from('abc'));}});
 const file=await api.getFile('file');assert.equal((await api.download(file)).quarantineRequired,true);
 assert.equal(calls.every(c=>new URL(c.url).hostname==='api.telegram.org'&&c.options.redirect==='error'),true);
 await assert.rejects(()=>api.download({path:'https://evil.test/file.jpg',size:3}),/Unsafe/);
 await assert.rejects(()=>api.download({path:'photos/../a.jpg',size:3}),/Unsafe/);
 const big=new TelegramBotApi({token:'123:fake',maxBytes:2,fetch:async()=>new Response(JSON.stringify({ok:true,result:{file_path:'photos/a.jpg',file_size:3}}))});
 await assert.rejects(()=>big.getFile('file'),/oversized/);
});
