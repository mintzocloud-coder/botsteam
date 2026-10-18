import {TelegramIntake,verifyWebhookSecret} from './telegram.js';
import {DurableAlbums} from './albums.js';
const error=(status,message)=>Object.assign(Error(message),{status});
/** Server composition only: resolver returns an existing verified installation/chat binding.
 * fixtureFiles is an in-memory server Map keyed by file_id; download is an optional real
 * server downloader. No client URL, tenant, scanner result or file bytes are trusted.
 */
export function createTelegramFetchIngestion({db,resolveBinding,fixtureFiles=new Map(),download,scanner,clock=Date.now,maxBytes=1048576}){
 if(!db?.transaction||typeof resolveBinding!=='function'||!(fixtureFiles instanceof Map)||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error('Trusted ingestion dependencies required');
 const scoped=async(tenant,work)=>db.transaction(async tx=>{await tx.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);return work(tx);});
 const hold=async(tx,tenant,sourceId)=>{
  const row=(await tx.query('SELECT content FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2',[tenant,sourceId])).rows[0];
  const messages=row?.content?.items?await Promise.all(row.content.items.map(async item=>(await tx.query('SELECT content FROM commerce.source_revision WHERE tenant_id=$1 AND source_id=$2 AND revision=$3',[tenant,item.source_id,item.source_revision])).rows[0]?.content)):[row?.content];
  if(messages.some(message=>message?._botsteam_assets?.some(asset=>asset.state!=='ready')))await tx.query("UPDATE commerce.intake_job SET state='held' WHERE tenant_id=$1 AND source_id=$2",[tenant,sourceId]);
 };
 return {
  async fetch(request){
   try{
    const installation=new URL(request.url).pathname.match(/^\/webhooks\/telegram\/([A-Za-z0-9_-]+)$/)?.[1];
    if(request.method!=='POST'||!installation)return Response.json({ok:false},{status:404});
    // Resolve installation secret before parsing any untrusted body.
    const installationBinding=await resolveBinding({installation});
    if(!verifyWebhookSecret(request.headers.get('x-telegram-bot-api-secret-token'),installationBinding?.secret))return Response.json({ok:false},{status:403});
    const reader=request.body?.getReader();if(!reader)throw error(400,'Body required');let size=0;const chunks=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw error(413,'Update limit');}chunks.push(value);}}finally{reader.releaseLock();}
    let update;try{update=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw error(400,'Invalid update');}
    if(!Number.isSafeInteger(update?.update_id)||update.update_id<0)throw error(400,'Update ID required');
    const key=['message','edited_message','channel_post','edited_channel_post'].find(key=>update[key]);
    if(!key)return Response.json({ok:true,ignored:true});
    const message=update[key];if(!Number.isSafeInteger(message.chat?.id)||!Number.isSafeInteger(message.message_id))throw error(400,'Message identity required');
    const binding=await resolveBinding({installation,chatId:String(message.chat.id)});
    if(!binding?.tenant_id||!binding.supplier_id||binding.verified!==true)throw error(403,'Verified chat binding required');
    const result=await scoped(binding.tenant_id,async tx=>{
     // Serialize duplicate deliveries before downloading or mutating source evidence.
     await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify([installation,String(update.update_id)])]);
     const existing=(await tx.query('SELECT source_id FROM commerce.inbox WHERE installation_id=$1 AND update_id=$2 AND event_revision=1',[installation,String(update.update_id)])).rows[0];
     if(existing)return {replay:true};
     const stored=(await tx.query('SELECT tenant_id,supplier_id FROM commerce.source_binding WHERE installation_id=$1 AND chat_id=$2',[installation,String(message.chat.id)])).rows[0];
     if(stored?.tenant_id!==binding.tenant_id||stored?.supplier_id!==binding.supplier_id)throw error(403,'Stored chat binding mismatch');
     if(message.text?.startsWith('/start '))throw error(400,'Use the dedicated identity-link service');
     const clean=structuredClone(message);delete clean._botsteam_assets;
     const media=message.document?[message.document]:message.photo?.length?[message.photo.at(-1)]:[];
     clean._botsteam_assets=[];
     if(['video','animation','audio','voice','video_note','sticker'].some(type=>message[type]))clean._botsteam_assets.push({state:'held',reason:'unsupported-media'});
     for(const file of media){
      if(typeof file.file_id!=='string'||!file.file_id)throw error(400,'File identity required');
      const fixture=fixtureFiles.get(file.file_id),loaded=fixture??(typeof download==='function'?await download({installation,fileId:file.file_id}):null);
      const assetId=JSON.stringify(['telegram',installation,String(message.chat.id),String(message.message_id),file.file_unique_id??file.file_id]);
      if(!loaded){clean._botsteam_assets.push({assetId,state:'held',reason:'download-unavailable'});continue;}
      const {Quarantine}=await import('./quarantine.js');
      clean._botsteam_assets.push(await new Quarantine({db:tx,scanner,clock}).inspect({tenant:binding.tenant_id,assetId,bytes:loaded.bytes,filename:loaded.filename??file.file_name??'photo.jpg',declaredMime:loaded.mime??file.mime_type??''}));
     }
     const intake=new TelegramIntake({db:{query:(...args)=>tx.query(...args),transaction:work=>work(tx)},clock});
     const accepted=await intake.accept(installation,{...update,[key]:clean});
     if(!message.media_group_id)await hold(tx,binding.tenant_id,JSON.stringify([installation,String(message.chat.id),String(message.message_id)]));
     return accepted;
    });
    return Response.json({ok:true,...result});
   }catch(e){return Response.json({ok:false,error:e.status?e.message:'Intake unavailable'},{status:e.status??503});}
  },
  /** Privileged worker only; existing DurableAlbums owns bounded due-window aggregation. */
  async finalizeAlbums({limit=200}={}){
   return db.transaction(async tx=>{
    const results=await new DurableAlbums({transaction:work=>work(tx)}).finalizeDue(clock(),limit);
    for(const result of results){await tx.query("SELECT set_config('app.tenant_id',$1,true)",[result.tenant]);await hold(tx,result.tenant,result.sourceId);}
    return results;
   });
  }
 };
}
