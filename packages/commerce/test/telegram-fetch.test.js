import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {createTelegramFetchIngestion} from '../src/telegram-fetch.js';
test('Fetch webhook authenticates, maps tenant, deduplicates and holds unavailable files',async()=>{
 const pg=new PGlite();for(const file of (await readdir(new URL('../migrations/',import.meta.url))).sort())await pg.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 // PGlite has no advisory locks; single-connection test execution is serialized.
 const wrap=tx=>({query:(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):tx.query(sql,args)});
 const db={transaction:work=>pg.transaction(tx=>work(wrap(tx)))};
 await pg.query("INSERT INTO commerce.source_binding VALUES('tenant','bot','42','supplier')");
 let now=1000;const service=createTelegramFetchIngestion({db,clock:()=>now,resolveBinding:async({chatId})=>chatId?{tenant_id:'tenant',supplier_id:'supplier',verified:true}:{secret:'secret'}});
 const send=async(update,secret='secret')=>service.fetch(new Request('https://example/webhooks/telegram/bot',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify(update)}));
 const update={update_id:1,message:{message_id:1,date:1,chat:{id:42},text:'catalog',_botsteam_assets:[{state:'ready'}]}};
 assert.equal((await send(update,'wrong')).status,403);
 assert.equal((await send(update)).status,200);
 assert.equal((await (await send(update)).json()).replay,true);
 assert.equal((await pg.query('SELECT count(*)::int AS count FROM commerce.inbox')).rows[0].count,1);
 assert.deepEqual((await pg.query('SELECT content FROM commerce.source_record')).rows[0].content._botsteam_assets,[]);
 const photo={file_id:'unavailable',file_unique_id:'unique'};
 assert.equal((await send({update_id:2,message:{message_id:2,date:2,chat:{id:42},photo:[photo]}})).status,200);
 assert.equal((await pg.query("SELECT state FROM commerce.intake_job WHERE source_id=$1",[JSON.stringify(['bot','42','2'])])).rows[0].state,'held');
 for(const n of [3,4])assert.equal((await send({update_id:n,message:{message_id:n,date:n,chat:{id:42},media_group_id:'album',photo:[{...photo,file_unique_id:'unique'+n}]}})).status,200);
 now=6001;const albums=await service.finalizeAlbums();assert.equal(albums.length,1);
 assert.equal((await pg.query('SELECT state FROM commerce.intake_job WHERE source_id=$1',[albums[0].sourceId])).rows[0].state,'held');
 assert.equal((await pg.query('SELECT content FROM commerce.source_record WHERE source_id=$1',[albums[0].sourceId])).rows[0].content.items.length,2);
 await pg.close();
});
