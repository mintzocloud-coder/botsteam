import {fileTypeFromBuffer} from 'file-type';
import sharp from 'sharp';
import {parse} from 'csv-parse/sync';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {csvCell} from './index.js';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const INTAKE_LIMITS=Object.freeze({bytes:25*1024*1024,pixels:40000000,pages:100,csvRows:10000,csvRecordBytes:1024*1024,csvColumns:1000});
export function safeSourceUrl(value,allowedHosts) {
 let url;try{url=new URL(value);}catch{throw new Error('Unsafe source URL');}
 if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||isIP(url.hostname)||url.hostname==='localhost'||!allowedHosts.includes(url.hostname))throw new Error('Unsafe source URL');
 return url.href;
}
export function parseCatalogCsv(bytes,{maxRows=INTAKE_LIMITS.csvRows}={}) {
 if(bytes.byteLength>INTAKE_LIMITS.bytes||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>INTAKE_LIMITS.csvRows)throw new Error('CSV_LIMIT');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(text.includes('\0'))throw new Error('CSV_BINARY');
 const rows=parse(text,{bom:true,skip_empty_lines:true,max_record_size:INTAKE_LIMITS.csvRecordBytes,relax_column_count:false,to:maxRows+2});
 if(rows.length<1||rows.length-1>maxRows)throw new Error('CSV_ROW_LIMIT');
 const headers=rows.shift();if(headers.length>INTAKE_LIMITS.csvColumns)throw new Error('CSV_COLUMN_LIMIT');if(headers.some(h=>!h.trim())||new Set(headers).size!==headers.length)throw new Error('CSV_HEADER');
 return {headers,rows}; // Formula-like fields remain inert strings; never evaluate.
}
export function exportCatalogCsv({headers,rows}) {return [headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n');}
function inspectPdf(bytes,maxPages) {
 return new Promise((resolve)=>{
  const worker=new Worker(new URL('./pdf-inspect-worker.js',import.meta.url),{workerData:{bytes,maxPages},resourceLimits:{maxOldGenerationSizeMb:64,stackSizeMb:4}});
  let done=false;const finish=result=>{if(done)return;done=true;clearTimeout(timer);void worker.terminate();resolve(result);};
  const timer=setTimeout(()=>finish({ok:false,reason:'PDF_RESOURCE_LIMIT'}),5000);
  worker.once('message',finish);worker.once('error',()=>finish({ok:false,reason:'PDF_RESOURCE_LIMIT'}));worker.once('exit',()=>finish({ok:false,reason:'PDF_INSPECTION_FAILED'}));
 });
}
export async function validateMedia(bytes,{filename='',declaredMime=''}={}) {
 if(!(bytes instanceof Uint8Array)||bytes.byteLength===0||bytes.byteLength>INTAKE_LIMITS.bytes)throw new Error('FILE_SIZE_LIMIT');
 const type=await fileTypeFromBuffer(bytes);let mime=type?.mime,metadata={};
 if(!type&&/\.csv$/i.test(filename)&&['text/csv','application/csv'].includes(declaredMime)){mime='text/csv';const parsed=parseCatalogCsv(bytes);metadata={rows:parsed.rows.length,columns:parsed.headers.length};}
 else if(['image/jpeg','image/png','image/webp'].includes(mime)) {
  const image=await sharp(bytes,{limitInputPixels:INTAKE_LIMITS.pixels,failOn:'error',animated:true}).metadata();
  if(!Number.isSafeInteger(image.width)||!Number.isSafeInteger(image.height)||image.width*image.height*(image.pages??1)>INTAKE_LIMITS.pixels)throw new Error('IMAGE_PIXEL_LIMIT');
  await sharp(bytes,{limitInputPixels:INTAKE_LIMITS.pixels,failOn:'error',animated:true}).timeout({seconds:5}).resize({width:1,height:1}).raw().toBuffer();
  metadata={width:image.width,height:image.height,pages:image.pages??1,exifPresent:Boolean(image.exif)};
 }else if(mime==='application/pdf') {
  if(!Buffer.from(bytes.subarray(0,8)).toString('ascii').startsWith('%PDF-'))throw new Error('PDF_HEADER');
  const pdf=await inspectPdf(bytes,INTAKE_LIMITS.pages);if(!pdf.ok)throw new Error(pdf.reason);metadata={pages:pdf.pages};
 }else throw new Error('UNSUPPORTED_MIME_ARCHIVE_OR_EXECUTABLE');
 if(declaredMime&&declaredMime!==mime&&!(mime==='text/csv'&&declaredMime==='application/csv'))throw new Error('MIME_MISMATCH');
 return {mime,metadata};
}
/** Bytes remain in an external quarantine object store; only opaque IDs/evidence persist here. */
export class Quarantine {
 constructor({db,scanner,clock=Date.now,scanTimeoutMs=5000}){if(!Number.isSafeInteger(scanTimeoutMs)||scanTimeoutMs<1||scanTimeoutMs>30000)throw new Error('Invalid scan deadline');this.db=db;this.scanner=scanner;this.clock=clock;this.scanTimeoutMs=scanTimeoutMs;}
 async inspect({tenant,assetId,bytes,filename,declaredMime}) {
  if(typeof tenant!=='string'||!tenant||typeof assetId!=='string'||!assetId||!(bytes instanceof Uint8Array))throw new Error('Scoped asset required');
  const digest=hash(bytes);
  const existing=await this.db.query(`SELECT digest,state,revision FROM commerce.quarantine_asset WHERE tenant_id=$1 AND asset_id=$2`,[tenant,assetId]);
  if(existing.rows.length&&existing.rows[0].digest!==digest)throw new Error('Asset identity immutable');
  // Hold is durable before parser/scanner executes; crash/restart cannot expose a ready asset.
  const reserved=await this.db.query(`INSERT INTO commerce.quarantine_asset(tenant_id,asset_id,digest,byte_size,state,reason) VALUES($1,$2,$3,$4,'held','validation-pending') ON CONFLICT(tenant_id,asset_id) DO UPDATE SET state='held',reason='validation-pending',revision=commerce.quarantine_asset.revision+1 WHERE commerce.quarantine_asset.digest=EXCLUDED.digest RETURNING revision`,[tenant,assetId,digest,bytes.byteLength]);
  if(!reserved.rows.length)throw new Error('Asset identity immutable');
  const expectedRevision=reserved.rows[0].revision;
  let state='held',reason='scanner-unavailable',mime=null,metadata={},scannerEvidence=null;
  try {
   ({mime,metadata}=await validateMedia(bytes,{filename,declaredMime}));
   if(this.scanner) {
    let scan,timer;const controller=new AbortController();try{scan=await Promise.race([Promise.resolve().then(()=>this.scanner({bytes,digest,mime,signal:controller.signal})),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},this.scanTimeoutMs);})]);}catch{scan=null;}finally{clearTimeout(timer);}
    if(scan?.status==='infected'){state='rejected';reason='malware-detected';}
    else if(scan?.status==='clean'&&scan.digest===digest&&typeof scan.engine==='string'&&scan.engine&&typeof scan.version==='string'&&scan.version&&Number.isSafeInteger(scan.observedAt)&&scan.observedAt<=this.clock()&&this.clock()-scan.observedAt<=60000){state='ready';reason='validated-and-scanned';scannerEvidence={digest,engine:scan.engine,version:scan.version,observedAt:scan.observedAt};}
    else reason='scanner-proof-unavailable';
   }
  }catch(error){state='rejected';reason=['FILE_SIZE_LIMIT','CSV_LIMIT','CSV_ROW_LIMIT','CSV_HEADER','CSV_COLUMN_LIMIT','CSV_BINARY','IMAGE_PIXEL_LIMIT','PDF_HEADER','PDF_RESOURCE_LIMIT','PDF_INVALID_ENCRYPTED_ACTIVE_OR_LIMIT','MIME_MISMATCH','UNSUPPORTED_MIME_ARCHIVE_OR_EXECUTABLE'].includes(error.message)?error.message:'invalid-file-or-scanner-error';}
  const updated=await this.db.query(`UPDATE commerce.quarantine_asset SET state=$3,reason=$4,mime=$5,metadata=$6,scanner_evidence=$7 WHERE tenant_id=$1 AND asset_id=$2 AND digest=$8 AND revision=$9 RETURNING state`,[tenant,assetId,state,reason,mime,JSON.stringify(metadata),scannerEvidence?JSON.stringify(scannerEvidence):null,digest,expectedRevision]);
  if(!updated.rows.length)return {assetId,state:'held',reason:'inspection-superseded'};
  return {assetId,state,reason,mime,metadata};
 }
 async get({tenant,assetId}) {return (await this.db.query(`SELECT asset_id,state,reason,mime,metadata,revision FROM commerce.quarantine_asset WHERE tenant_id=$1 AND asset_id=$2`,[tenant,assetId])).rows[0]??null;}
}
