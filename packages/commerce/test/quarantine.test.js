import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import sharp from 'sharp';
import {PDFDocument,PDFName,PDFString} from 'pdf-lib';
import {Quarantine,validateMedia,parseCatalogCsv,exportCatalogCsv,safeSourceUrl} from '../src/quarantine.js';
import {GroupingReviews} from '../src/grouping.js';
async function database(){const db=new PGlite();for(const file of ['001_commerce.sql','005_quarantine.sql'])await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));return db;}
const png=()=>sharp({create:{width:2,height:2,channels:3,background:'red'}}).png().toBuffer();
test('actual decoders reject disguised executables, malformed media, active PDFs and bounded CSV',async()=>{
 await assert.rejects(()=>validateMedia(Buffer.from('MZ executable'),{filename:'photo.png',declaredMime:'image/png'}));
 await assert.rejects(()=>validateMedia(Buffer.from([137,80,78,71,13,10,26,10]),{filename:'x.png'}));
 const image=await png();await assert.rejects(()=>validateMedia(image,{declaredMime:'application/pdf'}),/MIME_MISMATCH/);
 const doc=await PDFDocument.create();doc.addPage();assert.equal((await validateMedia(await doc.save())).metadata.pages,1);
 doc.catalog.set(PDFName.of('OpenAction'),PDFString.of('malicious'));await assert.rejects(async()=>validateMedia(await doc.save()),/PDF_INVALID/);
 const huge=await PDFDocument.create();for(let i=0;i<101;i++)huge.addPage();await assert.rejects(async()=>validateMedia(await huge.save()),/PDF_INVALID/);
 assert.throws(()=>parseCatalogCsv(Buffer.from('sku,name\na,x\nb,y'),{maxRows:1}),/CSV_ROW_LIMIT/);
 assert.throws(()=>parseCatalogCsv(Buffer.from('sku,sku\na,b')),/CSV_HEADER/);
 assert.throws(()=>parseCatalogCsv(Buffer.from('sku,name\na,"broken')),/Quote|quote/);
 assert.throws(()=>parseCatalogCsv(Buffer.from('sku\n\0')),/CSV_BINARY/);
 assert.throws(()=>parseCatalogCsv(Buffer.from(Array.from({length:1001},(_,i)=>'c'+i).join(','))),/CSV_COLUMN_LIMIT/);
 const csv=parseCatalogCsv(Buffer.from('sku,name\na,=CMD()'));assert.match(exportCatalogCsv(csv),/'=CMD/);
 assert.equal(safeSourceUrl('https://cdn.example/a',['cdn.example']),'https://cdn.example/a');
 for(const url of ['http://cdn.example/a','https://127.0.0.1/a','https://user@cdn.example/a','https://evil.example/a'])assert.throws(()=>safeSourceUrl(url,['cdn.example']));
});
test('persisted quarantine stays held without fresh matching AV proof and rejects malicious bytes',async()=>{
 const db=await database();try{const bytes=await png();let q=new Quarantine({db});
 assert.equal((await q.inspect({tenant:'a',assetId:'x',bytes})).state,'held');
 assert.equal((await new Quarantine({db}).get({tenant:'a',assetId:'x'})).state,'held');assert.equal(await q.get({tenant:'b',assetId:'x'}),null);
 q=new Quarantine({db,scanner:async()=>new Promise(()=>{}),scanTimeoutMs:10});assert.equal((await q.inspect({tenant:'a',assetId:'timeout',bytes})).state,'held');
 q=new Quarantine({db,scanner:async()=>({status:'clean',digest:'wrong',engine:'av',version:'1',observedAt:Date.now()})});assert.equal((await q.inspect({tenant:'a',assetId:'bad-proof',bytes})).state,'held');
 q=new Quarantine({db,scanner:async()=>({status:'infected'})});assert.equal((await q.inspect({tenant:'a',assetId:'infected',bytes})).state,'rejected');
 q=new Quarantine({db,scanner:async({digest})=>({status:'clean',digest,engine:'fixture-av',version:'test-only',observedAt:Date.now()})});assert.equal((await q.inspect({tenant:'a',assetId:'clean',bytes})).state,'ready');
 assert.equal((await db.query("SELECT scanner_evidence FROM commerce.quarantine_asset WHERE asset_id='clean'")).rows[0].scanner_evidence.digest,createHash('sha256').update(bytes).digest('hex'));
 await assert.rejects(()=>q.inspect({tenant:'a',assetId:'clean',bytes:Buffer.from('other')}),/immutable/);
 assert.equal((await q.inspect({tenant:'a',assetId:'exe',bytes:Buffer.from('MZ evil')})).state,'rejected');
 }finally{await db.close();}
});
test('grouping confirmation binds source revisions and invalidates on change',async()=>{
 const db=await database();try{await db.exec("INSERT INTO commerce.source_record VALUES('a','s',1,'{}')");const reviews=new GroupingReviews(db);
 const input={tenant:'a',reviewId:'r',groups:[{sourceIds:['s']}],evidence:[{method:'fixture'}],sourceRefs:[{sourceId:'s',revision:1}]};
 await reviews.propose(input);assert.equal((await reviews.confirm({tenant:'a',reviewId:'r',expectedRevision:1,actor:'reviewer'})).state,'confirmed');
 await db.exec("UPDATE commerce.source_record SET revision=2,content='{}' WHERE tenant_id='a' AND source_id='s'");
 assert.equal((await db.query("SELECT state FROM commerce.grouping_review")).rows[0].state,'review');
 await assert.rejects(()=>reviews.confirm({tenant:'a',reviewId:'r',expectedRevision:1,actor:'reviewer'}),/Stale/);
 await assert.rejects(()=>reviews.propose({...input,tenant:'b'}),/unscoped/);
 }finally{await db.close();}
});
test('older scanner completion cannot overwrite newer held inspection; RLS scopes persisted assets',async()=>{
 const db=await database();try{const bytes=await png();let release,started;const scanning=new Promise(resolve=>{started=resolve;});
 const first=new Quarantine({db,scanner:({digest})=>{started();return new Promise(resolve=>{release=()=>resolve({status:'clean',digest,engine:'fixture',version:'1',observedAt:Date.now()});});}});
 const pending=first.inspect({tenant:'a',assetId:'race',bytes});await scanning;
 await new Quarantine({db}).inspect({tenant:'a',assetId:'race',bytes});release();assert.equal((await pending).reason,'inspection-superseded');
 assert.equal((await first.get({tenant:'a',assetId:'race'})).state,'held');
 await db.exec("CREATE ROLE intake_app; GRANT USAGE ON SCHEMA commerce TO intake_app; GRANT SELECT,INSERT ON commerce.quarantine_asset TO intake_app; SET ROLE intake_app");
 assert.equal((await db.query('SELECT * FROM commerce.quarantine_asset')).rows.length,0);
 await db.query("SELECT set_config('app.tenant_id','b',false)");assert.equal((await db.query('SELECT * FROM commerce.quarantine_asset')).rows.length,0);
 await assert.rejects(()=>db.exec("INSERT INTO commerce.quarantine_asset(tenant_id,asset_id,digest,byte_size,state,reason) VALUES('a','x','x',1,'ready','bypass')"));
 }finally{await db.close();}
});
test('oversized decoded pixel and file dimensions fail before AV',async()=>{
 const image=await sharp({create:{width:6400,height:6400,channels:3,background:'red'}}).png().toBuffer();
 await assert.rejects(()=>validateMedia(image),/pixel limit|IMAGE_PIXEL_LIMIT/i);
 await assert.rejects(()=>validateMedia(Buffer.alloc(25*1024*1024+1)),/FILE_SIZE_LIMIT/);
});
test('held asset survives actual database close and reopen',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const dir=await mkdtemp(join(tmpdir(),'commerce-intake-'));let db;
 try{db=new PGlite(dir);for(const file of ['001_commerce.sql','005_quarantine.sql'])await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 await new Quarantine({db}).inspect({tenant:'a',assetId:'restart',bytes:await png()});await db.close();db=new PGlite(dir);
 assert.equal((await new Quarantine({db}).get({tenant:'a',assetId:'restart'})).state,'held');
 }finally{if(db)await db.close();await rm(dir,{recursive:true,force:true});}
});
