import {digest} from './index.js';
const identity=album=>[album.tenant,album.installation,album.chat,album.albumId];
async function contents(tx,params) {
 return (await tx.query(`SELECT message_id,source_id,source_revision FROM commerce.telegram_album_item WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4 ORDER BY message_id`,params)).rows;
}
async function revise(tx,{tenant,sourceId,items,kind}) {
 const previous=await tx.query(`SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2 FOR UPDATE`,[tenant,sourceId]);
 const revision=previous.rows.length?Number(previous.rows[0].revision)+1:1,content=JSON.stringify({items});
 if(previous.rows.length) await tx.query(`UPDATE commerce.source_record SET revision=$3,content=$4 WHERE tenant_id=$1 AND source_id=$2`,[tenant,sourceId,revision,content]);
 else await tx.query(`INSERT INTO commerce.source_record VALUES($1,$2,1,$3)`,[tenant,sourceId,content]);
 await tx.query(`INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,$3,$4,$5)`,[tenant,sourceId,revision,previous.rows.length?kind:'create',content]);
 return revision;
}
/** Called inside the ingress transaction. Persisted due_at is consumed by Temporal polling/activity. */
export async function appendAlbum(tx,{tenant,installation,chat,albumId,messageId,sourceId,sourceRevision,now}) {
 if(!Number.isSafeInteger(now)||[tenant,installation,chat,albumId,messageId,sourceId].some(v=>typeof v!=='string'||!v)) throw new Error('Album identity/clock required');
 const params=[tenant,installation,chat,albumId],aggregateSourceId=JSON.stringify(['album',installation,chat,albumId]);
 await tx.query(`INSERT INTO commerce.telegram_album(tenant_id,installation_id,chat_id,album_id,source_id,state,window_started_at,last_at,due_at) VALUES($1,$2,$3,$4,$5,'assembling',$6,$6,$7) ON CONFLICT DO NOTHING`,[...params,aggregateSourceId,now,now+5000]);
 const album=(await tx.query(`SELECT * FROM commerce.telegram_album WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4 FOR UPDATE`,params)).rows[0];
 const previousItem=await tx.query(`SELECT source_revision FROM commerce.telegram_album_item WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4 AND message_id=$5`,[...params,messageId]);
 if(previousItem.rows.length&&Number(previousItem.rows[0].source_revision)>=sourceRevision) return {sourceId:aggregateSourceId,replay:true};
 await tx.query(`INSERT INTO commerce.telegram_album_item VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,installation_id,chat_id,album_id,message_id) DO UPDATE SET source_revision=EXCLUDED.source_revision`,[...params,messageId,sourceId,sourceRevision]);
 const aggregate=await tx.query(`SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2`,[tenant,aggregateSourceId]);
 if(aggregate.rows.length) await revise(tx,{tenant,sourceId:aggregateSourceId,items:await contents(tx,params),kind:previousItem.rows.length?'edit':'late-media'});
 const first=album.state==='finalized'?now:Number(album.window_started_at),due=Math.min(now+5000,first+30000);
 await tx.query(`UPDATE commerce.telegram_album SET state='assembling',window_started_at=$5,last_at=$6,due_at=$7,review_required=review_required OR $8 WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4`,[...params,first,now,due,aggregate.rows.length>0]);
 return {sourceId:aggregateSourceId,dueAt:due,reviewRequired:aggregate.rows.length>0};
}
export class DurableAlbums {
 constructor(db) {this.db=db;}
 async finalizeDue(now,limit=200) {
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(limit)||limit<1||limit>200) throw new Error('Bounded clock/limit required');
  return this.db.transaction(async tx=>{
   const due=await tx.query(`SELECT * FROM commerce.telegram_album WHERE state='assembling' AND due_at<=$1 ORDER BY due_at,source_id LIMIT $2 FOR UPDATE SKIP LOCKED`,[now,limit]);
   const result=[];
   for(const row of due.rows) {
    const params=[row.tenant_id,row.installation_id,row.chat_id,row.album_id];
    const exists=await tx.query(`SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2`,[row.tenant_id,row.source_id]);
    const revision=exists.rows.length?Number(exists.rows[0].revision):await revise(tx,{tenant:row.tenant_id,sourceId:row.source_id,items:await contents(tx,params),kind:'create'});
    const raw=await tx.query(`SELECT r.content FROM commerce.telegram_album_item i JOIN commerce.source_revision r ON r.tenant_id=i.tenant_id AND r.source_id=i.source_id AND r.revision=i.source_revision WHERE i.tenant_id=$1 AND i.installation_id=$2 AND i.chat_id=$3 AND i.album_id=$4`,params);
    const contentHash=digest({album:raw.rows.map(({content:m})=>digest({text:m.text??m.caption??'',media:(m.photo??[]).map(p=>p.file_unique_id),document:m.document?.file_unique_id??null})).sort()});
    const supplier=(await tx.query(`SELECT supplier_id FROM commerce.source_binding WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3`,params.slice(0,3))).rows[0].supplier_id;
    await tx.query(`INSERT INTO commerce.intake_candidate(tenant_id,supplier_id,content_hash,source_id,source_revision) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[row.tenant_id,supplier,contentHash,row.source_id,revision]);
    const winner=(await tx.query(`SELECT source_id,source_revision FROM commerce.intake_candidate WHERE tenant_id=$1 AND supplier_id=$2 AND content_hash=$3`,[row.tenant_id,supplier,contentHash])).rows[0];
    const duplicateOf=winner.source_id===row.source_id?null:winner.source_id,duplicateRevision=duplicateOf&&winner.source_revision!==null?Number(winner.source_revision):null;
    if(!duplicateOf)await tx.query(`INSERT INTO commerce.intake_job(tenant_id,source_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[row.tenant_id,row.source_id]);
    await tx.query(`UPDATE commerce.telegram_album SET state='finalized',duplicate_source_id=$5,duplicate_source_revision=$6 WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4`,[...params,duplicateOf,duplicateRevision]);
    result.push({tenant:row.tenant_id,sourceId:row.source_id,revision,reviewRequired:row.review_required||Boolean(duplicateOf),duplicateOf,duplicateRevision});
   }
   return result;
  });
 }
 async dueAt({tenant,installation,chat,albumId}) {return (await this.db.query(`SELECT due_at,state FROM commerce.telegram_album WHERE tenant_id=$1 AND installation_id=$2 AND chat_id=$3 AND album_id=$4`,identity({tenant,installation,chat,albumId}))).rows[0]??null;}
}

/** Temporal worker registration helper; the workflow owns timers/retry policy. */
export function createAlbumActivities({db,clock=Date.now}) {
 const albums=new DurableAlbums(db);
 return {
  finalizeTelegramAlbums:async({limit=200}={})=>albums.finalizeDue(clock(),limit),
  nextTelegramAlbumDue:async()=>{
   const row=(await db.query(`SELECT min(due_at) AS due_at FROM commerce.telegram_album WHERE state='assembling'`)).rows[0];
   return row?.due_at===null?null:Number(row.due_at);
  }
 };
}
