import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {digest} from './index.js';
import {appendAlbum} from './albums.js';
const hash=value=>createHash('sha256').update(value).digest('hex');
const id=value=>{if(!Number.isSafeInteger(value)) throw new Error('Invalid Telegram integer identity'); return String(value);};
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
export function verifyWebhookSecret(actual,expected) {
 if(!nonempty(actual)||!nonempty(expected)) return false;
 return timingSafeEqual(createHash('sha256').update(actual).digest(),createHash('sha256').update(expected).digest());
}
/** Trusted ingress service uses a privileged connection; public callers never set tenant context. */
export class TelegramIntake {
 constructor({db,clock=Date.now,authorize,chatApis={}}) {this.db=db;this.clock=clock;this.authorize=authorize;this.chatApis=chatApis;}
 async bindManagedChat({principal,installation,chat,supplier}) {
  if(!principal?.tenant||!principal?.id||!nonempty(supplier)||!await this.authorize?.(principal,'telegram.bind')) throw new Error('Binding authorization required');
  const chatId=id(chat);if(chat>=0)throw new Error('Group or channel identity required');
  const api=this.chatApis[installation];if(!api||!Number.isSafeInteger(api.botId)||typeof api.getChatMember!=='function')throw new Error('Verified bot installation unavailable');
  const mapping=await this.db.query(`SELECT consumed_chat_id FROM commerce.telegram_link_nonce WHERE tenant_id=$1 AND principal_id=$2 AND installation_id=$3 AND consumed_at IS NOT NULL ORDER BY consumed_at DESC LIMIT 1`,[principal.tenant,principal.id,installation]);
  if(!mapping.rows.length)throw new Error('Link private Telegram identity first');
  const actorId=Number(mapping.rows[0].consumed_chat_id),botId=api.botId;
  const [actor,bot]=await Promise.all([api.getChatMember(chat,actorId),api.getChatMember(chat,botId)]);
  if(actor?.user?.id!==actorId||!['creator','administrator'].includes(actor.status)||bot?.user?.id!==botId||bot.status!=='administrator')throw new Error('Observed actor and bot admin rights required');
  const now=this.clock();
  return this.db.transaction(async tx=>{
   await tx.query(`INSERT INTO commerce.source_binding(tenant_id,installation_id,chat_id,supplier_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[principal.tenant,installation,chatId,supplier]);
   const bound=(await tx.query(`SELECT tenant_id,supplier_id FROM commerce.source_binding WHERE installation_id=$1 AND chat_id=$2`,[installation,chatId])).rows[0];
   if(bound.tenant_id!==principal.tenant||bound.supplier_id!==supplier)throw new Error('Binding conflict');
   await tx.query(`INSERT INTO commerce.telegram_chat_rights VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(tenant_id,installation_id,chat_id) DO UPDATE SET observed_at=EXCLUDED.observed_at,evidence=EXCLUDED.evidence`,[principal.tenant,installation,chatId,principal.id,String(botId),String(actorId),now,JSON.stringify({actor,bot})]);
   return {bound:true,chat:chatId,observedAt:now};
  });
 }
 async issueLink({principal,installation,supplier}) {
  if(!principal?.tenant||!principal?.id||!nonempty(installation)||!nonempty(supplier)||!await this.authorize?.(principal,'telegram.bind')) throw new Error('Binding authorization required');
  const token=randomBytes(32).toString('base64url'),expiresAt=this.clock()+600000;
  await this.db.query(`INSERT INTO commerce.telegram_link_nonce(token_hash,tenant_id,principal_id,installation_id,supplier_id,expires_at) VALUES($1,$2,$3,$4,$5,$6)`,[hash(token),principal.tenant,principal.id,installation,supplier,expiresAt]);
  return {token,expiresAt};
 }
 async accept(installation,update) {
  if(!nonempty(installation)) throw new Error('Installation required');
  const updateId=id(update.update_id),message=update.message??update.edited_message??update.channel_post??update.edited_channel_post;
  if(!message) return {ignored:true,reason:'unsupported-update-type'};
  const chat=id(message.chat?.id),messageId=id(message.message_id);
  if(message.text?.startsWith('/start ')) {
   const token=message.text.slice(7); if(!/^[A-Za-z0-9_-]{43}$/.test(token)||!message.from||message.chat.type!=='private') throw new Error('Private identity link required');
   const user=id(message.from.id); if(user!==chat) throw new Error('Identity/chat mismatch');
   return this.db.transaction(async tx=>{
    const receipt=await tx.query(`SELECT token_hash FROM commerce.telegram_link_nonce WHERE token_hash=$1 AND installation_id=$2 AND consumed_chat_id=$3 AND consumed_update_id=$4`,[hash(token),installation,chat,updateId]);
    if(receipt.rows.length) return {linked:true,replay:true};
    const nonce=await tx.query(`UPDATE commerce.telegram_link_nonce SET consumed_at=$3,consumed_chat_id=$4,consumed_update_id=$5 WHERE token_hash=$1 AND installation_id=$2 AND consumed_at IS NULL AND expires_at>$3 RETURNING tenant_id,supplier_id`,[hash(token),installation,this.clock(),chat,updateId]);
    if(!nonce.rows.length) throw new Error('Invalid expired or consumed nonce');
    const {tenant_id:tenant,supplier_id:supplier}=nonce.rows[0];
    await tx.query(`INSERT INTO commerce.source_binding(tenant_id,installation_id,chat_id,supplier_id) VALUES($1,$2,$3,$4) ON CONFLICT(installation_id,chat_id) DO NOTHING`,[tenant,installation,chat,supplier]);
    const binding=await tx.query(`SELECT tenant_id,supplier_id FROM commerce.source_binding WHERE installation_id=$1 AND chat_id=$2`,[installation,chat]);
    if(binding.rows[0]?.tenant_id!==tenant||binding.rows[0]?.supplier_id!==supplier) throw new Error('Binding conflict');
    return {linked:true};
   });
  }
  return this.db.transaction(async tx=>{
   const found=await tx.query(`SELECT tenant_id,supplier_id FROM commerce.source_binding WHERE installation_id=$1 AND chat_id=$2`,[installation,chat]);
   if(!found.rows.length) throw new Error('Unbound Telegram source');
   const {tenant_id:tenant,supplier_id:supplier}=found.rows[0];
   if(Number(chat)<0) {
    const rights=(await tx.query(`SELECT observed_at FROM commerce.telegram_chat_rights WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3`,[tenant,installation,chat])).rows[0];
    if(!rights||this.clock()-Number(rights.observed_at)>300000||this.clock()<Number(rights.observed_at))throw new Error('Refresh observed bot/source rights before intake');
   }
   const replay=await tx.query(`SELECT source_id FROM commerce.inbox WHERE installation_id=$1 AND update_id=$2 AND event_revision=1`,[installation,updateId]);
   if(replay.rows.length) return {replay:true};
   const sourceId=JSON.stringify([installation,chat,messageId]);
   const prior=await tx.query(`SELECT revision,content FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2 FOR UPDATE`,[tenant,sourceId]);
   const currentMessage=prior.rows[0]?.content,previousTimestamp=currentMessage?.edit_date??currentMessage?.date,nextTimestamp=message.edit_date??message.date;
   if(prior.rows.length && Number.isSafeInteger(previousTimestamp) && Number.isSafeInteger(nextTimestamp) && nextTimestamp<previousTimestamp) {
    await tx.query(`INSERT INTO commerce.inbox(tenant_id,installation_id,chat_id,update_id,event_revision,source_id,source_revision,payload) VALUES($1,$2,$3,$4,1,$5,$6,$7)`,[tenant,installation,chat,updateId,sourceId,prior.rows[0].revision,JSON.stringify(update)]);
    return {accepted:true,stale:true,revision:Number(prior.rows[0].revision)};
   }
   const content=JSON.stringify(message),revision=prior.rows.length?Number(prior.rows[0].revision)+1:1;
   if(prior.rows.length) await tx.query(`UPDATE commerce.source_record SET revision=$3,content=$4 WHERE tenant_id=$1 AND source_id=$2`,[tenant,sourceId,revision,content]);
   else await tx.query(`INSERT INTO commerce.source_record(tenant_id,source_id,revision,content) VALUES($1,$2,1,$3)`,[tenant,sourceId,content]);
   await tx.query(`INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,$3,$4,$5)`,[tenant,sourceId,revision,prior.rows.length?'edit':'create',content]);
   await tx.query(`INSERT INTO commerce.inbox(tenant_id,installation_id,chat_id,update_id,event_revision,source_id,source_revision,payload) VALUES($1,$2,$3,$4,1,$5,$6,$7)`,[tenant,installation,chat,updateId,sourceId,revision,JSON.stringify(update)]);
   const contentHash=digest({text:message.text??message.caption??'',media:(message.photo??[]).map(p=>p.file_unique_id),document:message.document?.file_unique_id??null});
   const candidate=await tx.query(`INSERT INTO commerce.intake_candidate(tenant_id,supplier_id,content_hash,source_id,source_revision) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING source_id`,[tenant,supplier,contentHash,sourceId,revision]);
   if(message.media_group_id) await appendAlbum(tx,{tenant,installation,chat,albumId:String(message.media_group_id),messageId,sourceId,sourceRevision:revision,now:this.clock()});
   else if(candidate.rows.length) await tx.query(`INSERT INTO commerce.intake_job(tenant_id,source_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[tenant,sourceId]);
   return {accepted:true,revision,duplicate:!candidate.rows.length};
  });
 }
}
export function telegramWebhook({intake,installations,maxBytes=1024*1024}) {
 return async(req,res)=>{
  const installation=req.url?.match(/^\/webhooks\/telegram\/([A-Za-z0-9_-]+)$/)?.[1];
  if(req.method!=='POST'||!installation||!Object.hasOwn(installations,installation)) {res.writeHead(404).end();return;}
  if(!verifyWebhookSecret(req.headers['x-telegram-bot-api-secret-token'],installations[installation])) {res.writeHead(403).end();return;}
  try {
   let total=0;const chunks=[];for await(const chunk of req) {total+=chunk.length;if(total>maxBytes) {res.writeHead(413).end();return;}chunks.push(chunk);}
   const update=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   await intake.accept(installation,update); // Durable transaction must resolve before ACK.
   res.writeHead(200,{'content-type':'application/json'}).end('{"ok":true}');
  } catch {res.writeHead(503,{'content-type':'application/json'}).end('{"ok":false}');}
 };
}
export class TelegramBotApi {
 constructor({token,fetch:fetcher,maxBytes=25*1024*1024}) {
  if(!/^\d+:[A-Za-z0-9_-]+$/.test(token)||typeof fetcher!=='function') throw new Error('Configured bot token and fetch required');
  this.token=token;this.fetch=fetcher;this.maxBytes=maxBytes;
 }
 async getChatMember(chatId,userId) {
  id(chatId);id(userId);
  const response=await this.fetch(`https://api.telegram.org/bot${this.token}/getChatMember`,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:chatId,user_id:userId})});
  if(!response.ok)throw new Error('Telegram rights unavailable');
  const data=await response.json();if(data.ok!==true||data.result?.user?.id!==userId)throw new Error('Telegram rights identity mismatch');
  return data.result;
 }
 async getFile(fileId) {
  if(!nonempty(fileId)) throw new Error('File ID required');
  const result=await this.fetch(`https://api.telegram.org/bot${this.token}/getFile`,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({file_id:fileId})});
  if(!result.ok) throw new Error('Telegram metadata unavailable');
  const data=await result.json();if(data.ok!==true||!nonempty(data.result?.file_path)||!Number.isSafeInteger(data.result.file_size)||data.result.file_size>this.maxBytes||data.result.file_size<0) throw new Error('Invalid or oversized file');
  const path=data.result.file_path;
  if(!/^[A-Za-z0-9_/-]+\.[A-Za-z0-9]+$/.test(path)||path.includes('..')||path.startsWith('/')) throw new Error('Unsafe file path');
  return {path,size:data.result.file_size};
 }
 async download(file) {
  if(!file||!Number.isSafeInteger(file.size)||file.size<0||file.size>this.maxBytes||typeof file.path!=='string'||!/^[A-Za-z0-9_/-]+\.[A-Za-z0-9]+$/.test(file.path)||file.path.includes('..')||file.path.startsWith('/')) throw new Error('Unsafe file');
  const response=await this.fetch(`https://api.telegram.org/file/bot${this.token}/${file.path}`,{redirect:'error'});
  if(!response.ok) throw new Error('Telegram file unavailable');
  let length=0;const chunks=[];for await(const part of response.body) {length+=part.length;if(length>this.maxBytes||length>file.size) throw new Error('File size exceeded'); chunks.push(part);}
  if(length!==file.size) throw new Error('Incomplete file');
  return {bytes:Buffer.concat(chunks),quarantineRequired:true};
 }
}
