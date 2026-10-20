import {computeCommerceInsights} from './insights.js';
import {generateListingDraft} from './listing-generator.js';
import {extractSourceFields} from './source-field-extractor.js';
import {GroupingReviews} from './grouping.js';
import {normalizeCommerceReport} from './report-normalizers.js';
import {randomUUID} from 'node:crypto';
import {digest,readiness,validateVariants,freezeSelection,listingKey} from './index.js';
import {SqlCommerceRepository} from './sql-repository.js';
import {parseCatalogCsv,Quarantine} from './quarantine.js';
export const workspaceMigration=`CREATE TABLE IF NOT EXISTS commerce.workspace_record(tenant_id text NOT NULL,kind text NOT NULL,id text NOT NULL,revision integer NOT NULL DEFAULT 1,state text NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,kind,id));
CREATE TABLE IF NOT EXISTS commerce.workspace_history(tenant_id text NOT NULL,kind text NOT NULL,id text NOT NULL,revision integer NOT NULL,state text NOT NULL,payload jsonb NOT NULL,actor_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,kind,id,revision));
ALTER TABLE commerce.workspace_record ENABLE ROW LEVEL SECURITY; ALTER TABLE commerce.workspace_record FORCE ROW LEVEL SECURITY;
ALTER TABLE commerce.workspace_history ENABLE ROW LEVEL SECURITY; ALTER TABLE commerce.workspace_history FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_scope ON commerce.workspace_record USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY workspace_history_scope ON commerce.workspace_history USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));`;
class Failure extends Error{constructor(status,message){super(message);this.status=status;}}
const requireValue=(v,m)=>{if(!v)throw new Failure(400,m);};
async function bodyOf(request){const reader=request.body?.getReader();requireValue(reader,'Body required');let size=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1048576)throw new Failure(413,'Body limit');chunks.push(value);}}finally{reader.releaseLock();}let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Failure(400,'Invalid JSON');}requireValue(body&&typeof body==='object'&&!Array.isArray(body),'Object required');return body;}
/** Durable, tenant-scoped workspace. External actions are represented solely by immutable intents.
 * resolvePrincipal authenticates and verifies CSRF; createCentralIntent is the trusted commerce-to-central adapter.
 */
export function createCommerceHandler({db,resolvePrincipal,createCentralIntent,resolveListingSchema,resolveSourceFieldMapping,scanner,publicationQueue,allowedOrigins=[]}){
 if(!db?.transaction||typeof resolvePrincipal!=='function')throw Error('Transactional DB and principal resolver required');
 return async request=>{const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 try{
 const origin=request.headers.get('origin');if(origin&&!allowedOrigins.includes(origin))throw new Failure(403,'Origin denied');
 const principal=await resolvePrincipal(request);if(!principal?.tenant_id||!principal?.actor_id)throw new Failure(401,'Authentication required');
 const write=request.method!=='GET';if(!principal.scopes?.includes(write?'commerce:write':'commerce:read'))throw new Failure(403,'Commerce permission denied');
 const path=new URL(request.url).pathname.replace(/^\/api\/v1\//,'');const [area,action]=path.split('/');
 const kind=area==='catalog'?({products:'product',drafts:'draft',batches:'batch',review:'review',inbox:'inbox',imports:'import',grouping:'grouping',insights:'insights'})[action]:({publishing:'publication',automation:'automation',orders:'orders',inventory:'inventory',ads:'ads',settlements:'settlements',pricing:'pricing',returns:'returns'})[area];
 if(!kind)throw new Failure(404,'Route unavailable');
 if(path==='publishing/queue'){
 if(!publicationQueue?.enqueue||!publicationQueue?.status)throw new Failure(503,'Publication queue unavailable');
 if(request.method==='GET'){const intentId=new URL(request.url).searchParams.get('intent_id');requireValue(typeof intentId==='string'&&intentId.length>0&&intentId.length<=200,'Exact publication intent required');const job=await publicationQueue.status({tenant:principal.tenant_id,intentId});if(!job)throw new Failure(404,'Publication job missing');return reply(200,job);}
 if(request.method!=='POST')throw new Failure(405,'Method denied');
 const input=await bodyOf(request);requireValue(Object.keys(input).length===1&&typeof input.intent_id==='string'&&input.intent_id.length>0&&input.intent_id.length<=200,'Only exact publication intent accepted');
 return reply(202,await publicationQueue.enqueue({tenant:principal.tenant_id,intentId:input.intent_id,actorId:principal.actor_id}));
 }

 return await db.transaction(async tx=>{
 await tx.query(`SELECT set_config('app.tenant_id',$1,true)`,[principal.tenant_id]);
 const list=async k=>(await tx.query('SELECT id,revision,state,payload,created_at FROM commerce.workspace_record WHERE tenant_id=$1 AND kind=$2 ORDER BY created_at DESC LIMIT 200',[principal.tenant_id,k])).rows;
 const get=async(k,id)=>{const row=(await tx.query('SELECT id,revision,state,payload FROM commerce.workspace_record WHERE tenant_id=$1 AND kind=$2 AND id=$3 FOR UPDATE',[principal.tenant_id,k,id])).rows[0];if(!row)throw new Failure(404,'Record missing');return row;};
 const save=async(k,id,state,payload,previous)=>{let result;if(previous)result=await tx.query('UPDATE commerce.workspace_record SET revision=revision+1,state=$4,payload=$5 WHERE tenant_id=$1 AND kind=$2 AND id=$3 AND revision=$6 RETURNING id,revision,state,payload',[principal.tenant_id,k,id,state,JSON.stringify(payload),previous.revision]);else result=await tx.query('INSERT INTO commerce.workspace_record(tenant_id,kind,id,state,payload) VALUES($1,$2,$3,$4,$5) RETURNING id,revision,state,payload',[principal.tenant_id,k,id,state,JSON.stringify(payload)]);const row=result.rows[0];if(!row)throw new Failure(409,'Revision conflict');await tx.query('INSERT INTO commerce.workspace_history(tenant_id,kind,id,revision,state,payload,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[principal.tenant_id,k,id,row.revision,state,JSON.stringify(payload),principal.actor_id]);return row;};
 if(!write){if(kind==='insights'){const records=(await tx.query("SELECT id,kind,revision,payload FROM commerce.workspace_record WHERE tenant_id=$1 AND kind IN ('orders','inventory','ads','settlements','pricing','returns') ORDER BY kind,id LIMIT 1001",[principal.tenant_id])).rows;if(records.length>1000)throw new Failure(413,'Insight report limit exceeded');return reply(200,computeCommerceInsights(records));}if(kind==='grouping')return reply(200,{items:(await tx.query('SELECT review_id AS id,revision,state,proposed,evidence,source_refs,confirmed_by FROM commerce.grouping_review WHERE tenant_id=$1 ORDER BY review_id LIMIT 200',[principal.tenant_id])).rows});if(kind==='inbox')return reply(200,{items:(await tx.query('SELECT s.source_id,s.revision,s.content,j.state FROM commerce.source_record s LEFT JOIN commerce.intake_job j USING(tenant_id,source_id) WHERE s.tenant_id=$1 LIMIT 200',[principal.tenant_id])).rows});if(kind==='review')return reply(200,{items:[...await list('draft'),...await list('batch')].filter(r=>r.state==='review')});return reply(200,{items:await list(kind)});}
 if(!['POST','PATCH'].includes(request.method))throw new Failure(405,'Method denied');
 if(request.method==='PATCH'&&['publication','automation','import','orders','inventory','ads','settlements','pricing','returns'].includes(kind))throw new Failure(405,'Immutable record');
 const b=await bodyOf(request);const id=b.id??randomUUID();const previous=request.method==='PATCH'?await get(kind,id):null;if(previous&&previous.revision!==b.expected_revision)throw new Failure(409,'Stale revision');let payload=b.payload??b;let state='review';
 if(kind==='grouping'){const reviews=new GroupingReviews({transaction:async work=>work(tx)});if(b.action==='confirm')return reply(200,await reviews.confirm({tenant:principal.tenant_id,reviewId:id,expectedRevision:b.expected_revision,actor:principal.actor_id}));return reply(201,await reviews.propose({tenant:principal.tenant_id,reviewId:id,groups:b.groups,evidence:b.evidence,sourceRefs:b.source_refs}));}
 if(kind==='product'){
 requireValue(payload.fields&&typeof payload.fields==='object','Product fields required');if(payload.variants?.length)validateVariants(payload.variants,payload.theme??[]);
 for(const listing of payload.listings??[]){requireValue(listing.target.org===principal.tenant_id,'Target tenant mismatch');listingKey(listing.target);}
 for(const offer of payload.offers??[])requireValue(payload.variants?.some(v=>v.sku===offer.sku)&&offer.supplier,'Offer requires canonical variant and supplier');
 state='active';
 }else if(kind==='draft'&&b.action==='generate'){
 requireValue(payload.target&&payload.target.org===principal.tenant_id,'Target tenant mismatch');listingKey(payload.target);
 requireValue(Array.isArray(payload.source_refs)&&payload.source_refs.length>0&&payload.source_refs.length<=100,'Exact source references required');
 const sources=[];const seen=new Set();for(const ref of payload.source_refs){requireValue(typeof ref.source_id==='string'&&Number.isSafeInteger(ref.revision)&&ref.revision>0&&!seen.has(ref.source_id),'Unique exact source references required');seen.add(ref.source_id);
 const source=(await tx.query('SELECT r.source_id,r.revision,r.content FROM commerce.source_revision r JOIN commerce.source_record s ON s.tenant_id=r.tenant_id AND s.source_id=r.source_id AND s.revision=r.revision WHERE r.tenant_id=$1 AND r.source_id=$2 AND r.revision=$3 FOR SHARE OF s',[principal.tenant_id,ref.source_id,ref.revision])).rows[0];requireValue(source,'Current exact source revision required');sources.push(source);}
 const extractionIssues=[];const projected=[];
 for(const source of sources){
 const raw=source.content;const needsMapping=raw&&(Object.hasOwn(raw,'caption')||Object.hasOwn(raw,'text')||Object.hasOwn(raw,'message_id')||Object.hasOwn(raw,'items'));
 if(needsMapping){const mapping=typeof resolveSourceFieldMapping==='function'?await resolveSourceFieldMapping({principal,target:structuredClone(payload.target),source:structuredClone(source),tx}):null;const extracted=extractSourceFields({source,mapping});projected.push(extracted.source);extractionIssues.push(...extracted.issues);}else projected.push(source);
 }
 let schema=null;if(typeof resolveListingSchema==='function')schema=await resolveListingSchema({principal,target:structuredClone(payload.target),tx});
 payload=generateListingDraft({target:payload.target,sources:projected,schema});payload.issues.push(...extractionIssues);state=payload.issues.length?'review':'ready';
 }else if(kind==='draft'){
 requireValue(payload.fields&&payload.target,'Fields and target required');requireValue(payload.target.org===principal.tenant_id,'Target tenant mismatch');listingKey(payload.target);
 const issues=readiness(payload.fields,['title','brand','description']);for(const ref of payload.source_refs??[]){const source=(await tx.query('SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2',[principal.tenant_id,ref.source_id])).rows[0];requireValue(source&&Number(source.revision)===ref.revision,'Current source revision required');}
 requireValue(Array.isArray(payload.source_refs)&&payload.source_refs.length>0,'Source provenance required');payload={...payload,issues};state=issues.length?'review':'ready';
 }else if(kind==='batch'&&b.action==='apply'){
 const batch=await get('batch',id);requireValue(batch.revision===b.expected_revision&&batch.state==='review','Exact current review batch required');
 const selected=b.selected_ids??batch.payload.selection.items.map(i=>i.id);requireValue(Array.isArray(selected)&&selected.length>0&&new Set(selected).size===selected.length&&selected.every(i=>batch.payload.selection.items.some(r=>r.id===i)),'Exact subset required');
 const items=[];for(const selectedId of selected){const frozen=batch.payload.selection.items.find(i=>i.id===selectedId);const draft=await get('draft',selectedId);requireValue(draft.revision===frozen.revision&&digest(draft)===digest(frozen),'Stale selected draft');const fields={...draft.payload.fields};for(const [field,value]of Object.entries(batch.payload.diff)){requireValue(value&&typeof value==='object'&&['source','confirmed'].includes(value.factuality),'Bulk values require field provenance');fields[field]=value;}const issues=[...readiness(fields,draft.payload.schema_required_fields??['title','brand','description']),...(draft.payload.generation?draft.payload.issues??[]:[])];items.push(await save('draft',draft.id,issues.length?'review':'ready',{...draft.payload,fields,issues},draft));}
 const snapshot=freezeSelection(items,selected);return reply(200,await save('batch',id,'review',{...batch.payload,selection:snapshot,items:items.map(r=>({id:r.id,revision:r.revision,state:r.state==='ready'?'ready':'unresolved'})),applied_diff:batch.payload.diff,diff:{},applied_by:principal.actor_id},batch));
 }else if(kind==='batch'){
 requireValue(Array.isArray(b.selected_ids)&&b.selected_ids.length>0,'Exact selections required');const rows=await list('draft');const snapshot=freezeSelection(rows.map(({created_at,...row})=>row),b.selected_ids);payload={selection:snapshot,items:snapshot.items.map(r=>({id:r.id,revision:r.revision,state:r.state==='ready'?'ready':'unresolved'})),diff:b.diff??{}};
 requireValue(Object.keys(payload.diff).every(k=>['title','description','price','keywords'].includes(k)),'Unsupported bulk field');state='review';
 }else if(kind==='review'){
 requireValue(['draft','batch'].includes(b.kind)&&['approve','reject'].includes(b.decision),'Review decision required');const record=await get(b.kind,b.id);if(record.revision!==b.expected_revision)throw new Failure(409,'Stale review');
 if(b.decision==='approve'){if(b.kind==='draft'){requireValue(record.state==='ready'&&!(record.payload.issues?.length),'Resolve draft facts before review');for(const ref of record.payload.source_refs){const source=(await tx.query('SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2',[principal.tenant_id,ref.source_id])).rows[0];requireValue(source&&Number(source.revision)===ref.revision,'Stale source revision');}}else {requireValue(Object.keys(record.payload.diff??{}).length===0,'Apply reviewed bulk diff before approval');const subset=b.selected_ids??record.payload.selection.items.map(i=>i.id);requireValue(Array.isArray(subset)&&subset.length>0&&new Set(subset).size===subset.length&&subset.every(id=>record.payload.selection.items.some(i=>i.id===id)),'Exact review subset required');record.payload.approved_manifest=record.payload.selection.items.filter(i=>subset.includes(i.id));for(const item of record.payload.approved_manifest){const current=await get('draft',item.id);requireValue(current.revision===item.revision&&current.state==='ready','Stale or unresolved batch selection');}}}
 return reply(200,await save(b.kind,b.id,b.decision==='approve'?'reviewed':'rejected',{...record.payload,review:{actor_id:principal.actor_id,digest:digest(record.payload),decision:b.decision}},record));
 }else if(kind==='publication'){
 requireValue(b.action==='submit'&&b.draft_id,'Submit requires draft');const draft=await get('draft',b.draft_id);requireValue(draft.state==='reviewed'&&draft.revision===b.expected_revision,'Reviewed exact draft required');
 for(const ref of draft.payload.source_refs){const source=(await tx.query('SELECT revision FROM commerce.source_record WHERE tenant_id=$1 AND source_id=$2',[principal.tenant_id,ref.source_id])).rows[0];requireValue(source&&Number(source.revision)===ref.revision,'Stale source revision');}
 if(typeof createCentralIntent!=='function')throw new Failure(503,'Trusted approval service unavailable');
 const intent={id,tenant_id:principal.tenant_id,draft_id:draft.id,draft_revision:draft.revision,payload:draft.payload,digest:digest(draft.payload)};const descriptor={kind:'marketplace.publish',snapshot:draft.payload,snapshot_digest:intent.digest,slot:{tenant_id:principal.tenant_id,provider:draft.payload.target.provider,seller_id:draft.payload.target.seller,marketplace:draft.payload.target.marketplace},draft_id:draft.id,draft_revision:draft.revision};const approval=await createCentralIntent({principal,intent,descriptor,tx});requireValue(approval?.central_intent_id===id&&/^[a-f0-9]{64}$/.test(approval.central_digest)&&approval.state==='awaiting-approval','Trusted approval binding required');const reservation=await new SqlCommerceRepository(tx).reserve(draft.payload.target,id);if(!reservation.acquired)throw new Failure(409,'Target already reserved');payload={...intent,central_intent_id:approval.central_intent_id,central_digest:approval.central_digest};state='awaiting-approval';
 }else if(kind==='automation'){
 const source=await get('batch',b.source_batch_id);requireValue(source.state==='reviewed','Successful reviewed source batch required');requireValue(source.payload.items.every(i=>i.state==='ready'),'Source batch must contain ready items');requireValue(Number.isSafeInteger(b.max_items)&&b.max_items>0&&b.max_items<=200&&Number.isSafeInteger(b.interval_minutes)&&b.interval_minutes>=60,'Bounded automation policy required');payload={source_batch_id:source.id,source_revision:source.revision,max_items:b.max_items,interval_minutes:b.interval_minutes,enabled:false};state='paused';
 }else if(kind==='import'){
 requireValue(typeof b.content_base64==='string','Encoded file required');const bytes=Buffer.from(b.content_base64,'base64');const quarantine=new Quarantine({db:tx,scanner});const result=await quarantine.inspect({tenant:principal.tenant_id,assetId:id,bytes,filename:b.filename,declaredMime:b.mime});payload={asset:result};state=result.state;if(state==='ready'){const content={asset_id:id,mime:result.mime,metadata:result.metadata};await tx.query('INSERT INTO commerce.source_record(tenant_id,source_id,content) VALUES($1,$2,$3)',[principal.tenant_id,id,JSON.stringify(content)]);await tx.query("INSERT INTO commerce.source_revision(tenant_id,source_id,revision,kind,content) VALUES($1,$2,1,'create',$3)",[principal.tenant_id,id,JSON.stringify(content)]);await tx.query('INSERT INTO commerce.intake_job(tenant_id,source_id,state) VALUES($1,$2,$3)',[principal.tenant_id,id,'queued']);}
 }else if(['orders','inventory','ads','settlements','pricing','returns'].includes(kind)){
 requireValue(b.format==='csv'&&typeof b.csv==='string'&&typeof b.source==='string','CSV source report required');const parsed=parseCatalogCsv(Buffer.from(b.csv));requireValue(parsed.headers.includes('id'),'Report requires stable id column');const raw=parsed.rows.map(values=>Object.fromEntries(parsed.headers.map((h,i)=>[h,values[i]])));const rows=normalizeCommerceReport(kind,raw,{source:b.source,estimated:b.estimated??false});payload={source:b.source,rows,report_digest:digest(rows),mode:'read-only-report'};state='imported';
 }else throw new Failure(405,'Mutation unavailable');
 return reply(previous?200:201,await save(kind,id,state,payload,previous));
 });
 }catch(error){return reply(error.status??400,{error:error.status?error.message:'Request rejected'});}
 };
}
