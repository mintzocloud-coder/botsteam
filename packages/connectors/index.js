/** Explicit non-live adapter for deterministic integration tests; no network calls. */
export class FixtureMarketplace {
 constructor(){this.live=false;this.rows=new Map();}
 key({sellerId,marketplaceId,sku}){if(!sellerId||!marketplaceId||!sku)throw Error('explicit seller/marketplace/SKU required');return JSON.stringify([sellerId,marketplaceId,sku]);}
 async submit(listing){const key=this.key(listing);if(!listing.attributes||typeof listing.attributes!=='object')throw Error('attributes required');this.rows.set(key,structuredClone(listing));return {status:'submitted',receipt:`fixture:${key}`,evidenceLevel:'fixture-passed'};}
 async observe(identity){return {status:this.rows.has(this.key(identity))?'processing':'absent',evidenceLevel:'fixture-passed',live:false};}
}
export class CapabilityLedger {
 #proofs=new Map();
 key({provider,marketplaceId,operation,productType}){if(!provider||!marketplaceId||!operation||!productType)throw Error('capability scope required');return JSON.stringify([provider,marketplaceId,operation,productType]);}
 record(proof){if(!['fixture-passed','sandbox-passed','authorized-production-passed'].includes(proof.evidenceLevel)||!proof.evidenceRef)throw Error('proof evidence required');this.#proofs.set(this.key(proof),structuredClone(proof));}
 lookup(scope){return structuredClone(this.#proofs.get(this.key(scope)));}
 liveReady(scope){return this.lookup(scope)?.evidenceLevel==='authorized-production-passed';}
}
/** Adapters implement generate with official SDKs in their host; credentials never enter requests. */
export class ProviderRouter {
 #providers=new Map();
 register(provider){if(!provider.id||typeof provider.generate!=='function'||!Array.isArray(provider.models)||!Array.isArray(provider.regions))throw Error('invalid provider adapter');this.#providers.set(provider.id,provider);}
 async generate(request,grant){const p=this.#providers.get(request.providerId);if(!p||request.organizationId!==grant.organizationId||!grant.providerIds.includes(p.id)||!grant.models.includes(request.model)||!p.models.includes(request.model)||!grant.regions.includes(request.region)||!p.regions.includes(request.region)||!grant.reservationIds.includes(request.budgetReservationId))throw Error('provider route denied');if(!Array.isArray(request.messages)||request.messages.length===0)throw Error('messages required');const result=await p.generate({model:request.model,messages:structuredClone(request.messages),region:request.region});return {...result,evidenceLevel:p.live?'adapter-result':'fixture-passed'};}
}
