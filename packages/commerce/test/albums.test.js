import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {TelegramIntake} from '../src/telegram.js';
import {DurableAlbums,createAlbumActivities} from '../src/albums.js';

test('SQL albums survive database restart, finalize quiet/max windows, late media invalidates approvals; observed group/channel rights gate intake',async()=>{
 const path=await mkdtemp(join(tmpdir(),'botsteam-album-'));let db=new PGlite(path);
 try {
 for(const file of ['001_commerce.sql','002_telegram.sql','003_albums.sql','004_album_duplicates.sql'])await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 let now=100,admin=true;const principal={tenant:'org',id:'owner'};
 const chatApis={bot:{botId:123,getChatMember:async(chat,user)=>({user:{id:user},status:admin?'administrator':'member'})}};
 let intake=new TelegramIntake({db,clock:()=>now,authorize:async()=>true,chatApis});
 await assert.rejects(()=>intake.bindManagedChat({principal,installation:'bot',chat:-99,supplier:'supplier'}),/Link private/);
 const link=await intake.issueLink({principal,installation:'bot',supplier:'supplier'});
 await intake.accept('bot',{update_id:1,message:{message_id:1,chat:{id:42,type:'private'},from:{id:42},text:'/start '+link.token}});
 admin=false;await assert.rejects(()=>intake.bindManagedChat({principal,installation:'bot',chat:-99,supplier:'supplier'}),/admin rights/);
 admin=true;assert.equal((await intake.bindManagedChat({principal,installation:'bot',chat:-99,supplier:'supplier'})).bound,true);
 const update=(updateId,messageId,albumId='album')=>({update_id:updateId,channel_post:{message_id:messageId,chat:{id:-99,type:'channel'},date:100,media_group_id:albumId,photo:[{file_unique_id:'image'+messageId}],caption:'source'}});
 await intake.accept('bot',update(2,10)); now=4000;await intake.accept('bot',update(3,11));
 let albums=new DurableAlbums(db);assert.equal(Number((await albums.dueAt({tenant:'org',installation:'bot',chat:'-99',albumId:'album'})).due_at),9000);
 assert.equal((await albums.finalizeDue(8999)).length,0);
 await db.close(); db=new PGlite(path); // Actual persisted PostgreSQL restart, not just class recreation.
 albums=new DurableAlbums(db);let finalized=await albums.finalizeDue(9000);assert.equal(finalized.length,1);assert.equal(finalized[0].revision,1);
 assert.equal((await albums.finalizeDue(9001)).length,0);
 const sourceId=finalized[0].sourceId;
 await db.query(`INSERT INTO commerce.draft VALUES('org','draft',1,'approved','{}')`);
 await db.query(`INSERT INTO commerce.draft_source VALUES('org','draft',$1,1)`,[sourceId]);
 await db.query(`INSERT INTO commerce.approval_reference VALUES('org','approval','draft',1,'approved')`);
 now=10000;intake=new TelegramIntake({db,clock:()=>now,authorize:async()=>true,chatApis});await intake.accept('bot',update(4,12));
 assert.equal((await db.query(`SELECT state FROM commerce.approval_reference`)).rows[0].state,'invalidated');
 assert.equal((await db.query(`SELECT state FROM commerce.draft`)).rows[0].state,'review');
 finalized=await albums.finalizeDue(15000);assert.equal(finalized[0].revision,2);assert.equal(finalized[0].reviewRequired,true);
 assert.equal((await db.query(`SELECT count(*) AS n FROM commerce.intake_job`)).rows[0].n,1);
 await db.close();db=new PGlite(path);albums=new DurableAlbums(db);
 intake=new TelegramIntake({db,clock:()=>now,authorize:async()=>true,chatApis});
 now=16000;
 // Forwarded album has different message/album envelopes, identical source-grounded content.
 for(let i=0;i<3;i++) {
  const forwarded=update(20+i,20+i,'forwarded');forwarded.channel_post.photo=[{file_unique_id:'image'+(10+i)}];
  await intake.accept('bot',forwarded);
 }
 const duplicate=await albums.finalizeDue(21000);assert.equal(duplicate[0].duplicateOf,sourceId);assert.equal(duplicate[0].duplicateRevision,2);
 assert.equal((await db.query(`SELECT count(*) AS n FROM commerce.intake_job`)).rows[0].n,1);
 assert.equal(Number((await db.query(`SELECT revision FROM commerce.source_record WHERE tenant_id='org' AND source_id=$1`,[sourceId])).rows[0].revision),2);
 now=22000;
 for(let i=0;i<2;i++) {
  const old=update(30+i,30+i,'old-forward');old.channel_post.photo=[{file_unique_id:'image'+(10+i)}];await intake.accept('bot',old);
 }
 const historical=await albums.finalizeDue(27000);assert.equal(historical[0].duplicateOf,sourceId);assert.equal(historical[0].duplicateRevision,1);
 assert.equal((await db.query(`SELECT count(*) AS n FROM commerce.intake_job`)).rows[0].n,1);
 const activities=createAlbumActivities({db,clock:()=>now});assert.equal(await activities.nextTelegramAlbumDue(),null);
 // Continuous media refreshes quiet timer but must stop at the max 30-second window.
 for(let i=0;i<=30;i++){now=30000+i*1000;await intake.accept('bot',update(100+i,100+i,'continuous'));}
 assert.equal(await activities.nextTelegramAlbumDue(),60000);
 assert.equal((await activities.finalizeTelegramAlbums()).length,1);
 now=400000;await assert.rejects(()=>intake.accept('bot',update(500,500)),/Refresh observed/);
 assert.equal((await db.query(`SELECT count(*) AS n FROM commerce.inbox WHERE update_id='500'`)).rows[0].n,0);
 }finally{await db.close();await rm(path,{recursive:true,force:true});}
});
