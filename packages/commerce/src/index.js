import { createHash } from 'node:crypto';

function required(value, name) { if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} required`); return value; }
function key(parts) { return JSON.stringify(parts.map((v) => required(v, 'key component'))); }
function clone(value) { return structuredClone(value); }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite value');
  return value;
}
export function digest(value) { return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex'); }
export function variantSignature(attributes) {
  if (!attributes || Object.keys(attributes).length === 0) throw new Error('Variation attributes required');
  const entries=Object.entries(attributes).map(([k,v]) => [required(k,'attribute').normalize('NFC').trim().toLowerCase(), required(v,'value').normalize('NFC').trim().toLowerCase()]);
  if(new Set(entries.map(([k])=>k)).size!==entries.length) throw new Error('Duplicate normalized attribute');
  return digest(Object.fromEntries(entries));
}
export function validateVariants(children, theme) {
  const skus = new Set(), signatures = new Set();
  for (const child of children) {
    required(child.sku,'SKU');
    if (skus.has(child.sku)) throw new Error('Duplicate child SKU');
    skus.add(child.sku);
    if (theme.some(a => !child.attributes?.[a]) || Object.keys(child.attributes).some(a => !theme.includes(a))) throw new Error('Variation theme mismatch');
    const signature = variantSignature(child.attributes);
    if (signatures.has(signature)) throw new Error('Duplicate variation');
    signatures.add(signature);
  }
  return true;
}
export function readiness(fields, requiredFields) {
  return requiredFields.flatMap(name => {
    const f = fields[name];
    if (!f || f.value === null || f.value === undefined || (typeof f.value === 'string' && !f.value.trim())) return [{code:'MISSING_FACT',field:name}];
    if (!['source','confirmed'].includes(f.factuality)) return [{code:'UNSUPPORTED_FACT',field:name}];
    if (!f.sourceRevision || (f.factuality === 'source' && !f.sourceAsset) || (f.factuality === 'confirmed' && (!f.confirmationActor || !f.confirmationTime))) return [{code:'MISSING_PROVENANCE',field:name}];
    return [];
  });
}
export function regenerateFields(current, generated, selected) {
  const result = clone(current);
  for (const field of selected) if (current[field]?.factuality !== 'confirmed' && Object.hasOwn(generated,field)) result[field] = clone(generated[field]);
  return result;
}

/** In-memory reference repository. Production must provide transactional durable storage. */
export class CatalogInbox {
  #bindings = new Map(); #events = new Map(); #content = new Map(); #albums = new Map();
  bind({tenant,installation,chat,supplier,verified}) {
    if (verified !== true) throw new Error('Observed verified source binding required');
    const binding = {tenant:required(tenant,'tenant'), installation:required(installation,'installation'),chat:required(chat,'chat'),supplier:required(supplier,'supplier')};
    const k = key([installation,chat]);
    if (this.#bindings.has(k) && this.#bindings.get(k).tenant !== tenant) throw new Error('Source already bound');
    this.#bindings.set(k, binding);
  }
  ingest(event, now) {
    if (!Number.isSafeInteger(now)) throw new Error('Clock required');
    const binding = this.#bindings.get(key([event.installation,event.chat]));
    if (!binding || binding.tenant !== event.tenant) throw new Error('Unbound tenant source');
    const eventKey = key([binding.tenant,event.installation,required(event.updateId,'updateId')]);
    if (this.#events.has(eventKey)) return {...clone(this.#events.get(eventKey)), replay:true};
    const contentKey = key([binding.tenant,binding.supplier,required(event.contentHash,'content hash')]);
    const duplicateOf = this.#content.get(contentKey) ?? null;
    const result = {eventKey,tenant:binding.tenant,supplier:binding.supplier,duplicateOf,createJob:!duplicateOf};
    if (!duplicateOf) this.#content.set(contentKey,eventKey);
    if (event.albumId) {
      const albumKey = key([binding.tenant,event.installation,event.chat,event.albumId]);
      let album = this.#albums.get(albumKey);
      if (!album) album = {id:albumKey,revision:1,firstAt:now,lastAt:now,state:'assembling',items:[],reviewRequired:false};
      else if (album.state === 'finalized') { album.revision++; album.firstAt=now; album.state='assembling'; album.reviewRequired=true; }
      album.items.push(eventKey); album.lastAt=now;
      this.#albums.set(albumKey,album); result.album=clone(album);
    }
    this.#events.set(eventKey,clone(result));
    return result;
  }
  settle(now) {
    for (const album of this.#albums.values()) if (album.state === 'assembling' && (now-album.lastAt >=5000 || now-album.firstAt >=30000)) album.state='finalized';
    return clone([...this.#albums.values()]);
  }
}
export function listingKey(target) { return key(['org','provider','seller','marketplace','sku'].map(k=>target[k])); }
export class ListingReservations {
  #rows = new Map();
  reserve(target, intentId) {
    required(intentId,'intent'); const k=listingKey(target), row=this.#rows.get(k);
    if (row) return {acquired:row.intentId===intentId,key:k,...clone(row)};
    const next={intentId,state:'reserved'}; this.#rows.set(k,next); return {acquired:true,key:k,...next};
  }
  reserveBatch(targets,intentId) {
    const keys=targets.map(listingKey).sort();
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate batch listing key');
    if (keys.some(k=>this.#rows.has(k)&&this.#rows.get(k).intentId!==intentId)) return {acquired:false};
    for (const k of keys) if (!this.#rows.has(k)) this.#rows.set(k,{intentId,state:'reserved'});
    return {acquired:true,keys};
  }
}
export function duplicateDecision({existingTarget,similarity,exactProduct,newVariant=false,newMarketplace=false}) {
  if (existingTarget) return 'existing-listing-review';
  if (newVariant || newMarketplace) return 'eligible-distinct-target';
  if (exactProduct) return 'existing-product-alternate-offer';
  if (similarity !== undefined) return 'ambiguous-review';
  return 'new-product-review';
}
export const BATCH_STATES = Object.freeze(['unresolved','duplicate-held','ready','approved','queued','submitted','processing','verified-live','rejected','suppressed','unknown']);
export function batchCounts(rows) {
  const counts=Object.fromEntries(BATCH_STATES.map(s=>[s,0])); counts.total=rows.length;
  for(const row of rows) counts[BATCH_STATES.includes(row.state)?row.state:'unknown']++;
  return counts;
}
export function freezeSelection(rows, selectedIds) {
  if(new Set(rows.map(r=>r.id)).size!==rows.length) throw new Error('Duplicate row identity');
  if(selectedIds.length>200) throw new Error('Manifest requires linked shards of at most 200 items');
  if(new Set(selectedIds).size!==selectedIds.length) throw new Error('Duplicate selection');
  const items=selectedIds.map(id=>{const row=rows.find(r=>r.id===id); if(!row || !Number.isSafeInteger(row.revision) || row.revision<1) throw new Error('Missing row or revision'); return clone(row);}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return {items,digest:digest(items)};
}
export function validateSelection(snapshot, current) {
  if(digest(snapshot.items)!==snapshot.digest) return false;
  return snapshot.items.every(item=>{const row=current.find(r=>r.id===item.id); return row && digest(row)===digest(item);});
}
export function simplifiedPrice({fixedCostsMinor,feeRateBps,marginBps,currency,confirmed,model,floorMinor=0,ceilingMinor=Number.MAX_SAFE_INTEGER}) {
  required(currency,'currency');
  if(!confirmed || model!=='simplified-net-sale') throw new Error('Confirmed versioned cost model required');
  if(![fixedCostsMinor,feeRateBps,marginBps,floorMinor,ceilingMinor].every(Number.isSafeInteger) || fixedCostsMinor<0 || feeRateBps<0 || marginBps<0 || feeRateBps+marginBps>=10000 || floorMinor<0 || ceilingMinor<floorMinor) throw new Error('Invalid pricing inputs');
  const numerator=BigInt(fixedCostsMinor)*10000n, denominator=10000n-BigInt(feeRateBps)-BigInt(marginBps);
  const amountMinor=(numerator+denominator-1n)/denominator;
  if(amountMinor<BigInt(floorMinor)||amountMinor>BigInt(ceilingMinor)) throw new Error('Price outside bounds');
  return {amountMinor:Number(amountMinor),currency,estimated:true,model};
}
export function csvCell(value) {
  let text=String(value??'');
  if(/^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}

export function publicationOutcome({status,readBack,expectedTarget,now,maxAgeMs=60000}) {
  const known=new Set(['submitted','processing','rejected','suppressed']);
  if(known.has(status)) return {state:status,verified:false};
  let targetMatches=false;
  try { targetMatches=listingKey(expectedTarget)===listingKey(readBack?.target); } catch { /* incomplete target fails closed */ }
  const observedAt=Date.parse(readBack?.observedAt);
  if(status==='live' && targetMatches && Number.isSafeInteger(now) && Number.isSafeInteger(maxAgeMs) && maxAgeMs>0 && Number.isFinite(observedAt) && observedAt<=now && now-observedAt<=maxAgeMs && readBack?.active===true && typeof readBack?.providerReference==='string' && readBack.providerReference.trim()) return {state:'verified-live',verified:true};
  return {state:'unknown',verified:false};
}

/** Distinct canonical product, variation, supplier offer and target listing identities. */
export class CanonicalCatalog {
  #records=new Map();
  #get(tenant,id,type) {
    const record=this.#records.get(key([tenant,id]));
    if(!record || record.type!==type) throw new Error('Scoped catalog reference missing');
    return record;
  }
  #put(tenant,id,type,data) {
    const k=key([tenant,id]); if(this.#records.has(k)) throw new Error('Catalog identity already exists');
    const record={...clone(data),tenant,id,type,revision:1}; this.#records.set(k,record); return clone(record);
  }
  createProduct({tenant,id,fields={}}) { return this.#put(tenant,id,'product',{fields}); }
  createVariant({tenant,id,productId,sku,attributes}) {
    this.#get(tenant,productId,'product'); required(sku,'SKU'); const signature=variantSignature(attributes);
    for(const record of this.#records.values()) if(record.tenant===tenant && record.type==='variant' && record.productId===productId && (record.signature===signature || record.sku===sku)) throw new Error('Duplicate canonical variant');
    return this.#put(tenant,id,'variant',{productId,sku,attributes,signature});
  }
  createOffer({tenant,id,variantId,supplier,fields}) {
    this.#get(tenant,variantId,'variant'); required(supplier,'supplier');
    return this.#put(tenant,id,'offer',{variantId,supplier,fields});
  }
  linkListing({tenant,id,variantId,target,providerReference}) {
    this.#get(tenant,variantId,'variant'); if(target.org!==tenant) throw new Error('Target tenant mismatch');
    const targetKey=listingKey(target);
    for(const record of this.#records.values()) if(record.type==='listing' && record.targetKey===targetKey) throw new Error('Existing target listing');
    return this.#put(tenant,id,'listing',{variantId,target,targetKey,providerReference:required(providerReference,'provider reference')});
  }
  get({tenant,id,type}) { return clone(this.#get(tenant,id,type)); }
  updateProduct({tenant,id,expectedRevision,fields}) {
    const product=this.#get(tenant,id,'product');
    if(product.revision!==expectedRevision) throw new Error('Stale canonical revision');
    product.fields=clone(fields); product.revision++; return clone(product);
  }
}
