export {createAmazonOperationalReadClient} from './amazon-reads.mjs';
/** Trusted adapter contract. No caller-provided URLs, credentials or verified identity. */
export function createFixtureMarketplaceAdapter({seller_id='fixture-seller',marketplace_id='fixture-marketplace'}={}) {
 return Object.freeze({evidence_level:'fixture',async beginAuthorization({state}) {return {authorization_url:`https://fixture.invalid/authorize?state=${encodeURIComponent(state)}`};},async completeAuthorization({code}) {if(code!=='fixture-authorized')throw Error('Authorization rejected');return {seller_id,marketplace_id,evidence_level:'fixture',receipt:'fixture-consent'};},async observe(){return {healthy:true,evidence_level:'fixture',receipt:'fixture-read-only-observation'};},async revoke(){return {revoked:true,evidence_level:'fixture'};},async test(){return {ok:true,read_only:true,evidence_level:'fixture',receipt:'fixture-read-test'};}});
}
async function boundedJson(response){
 const reader=response.body?.getReader();if(!reader)throw Error('Marketplace response unavailable');let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1048576){await reader.cancel();throw Error('Marketplace response limit exceeded');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const value of chunks){bytes.set(value,offset);offset+=value.byteLength;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('Marketplace response invalid');}
}
/** Amazon SP-API read-only client. Token refresh belongs to a server credential vault.
 * API path: Sellers API v1 getMarketplaceParticipations. Live OAuth is separately unverified.
 */
export function createAmazonReadClient({region,accessToken,fetchImpl=fetch}) {
 const origins={NA:'https://sellingpartnerapi-na.amazon.com',EU:'https://sellingpartnerapi-eu.amazon.com',FE:'https://sellingpartnerapi-fe.amazon.com'};
 if(!origins[region]||typeof accessToken!=='function')throw Error('Trusted Amazon configuration required');
 return {async test(){const token=await accessToken();if(!token)throw Error('Amazon credentials unavailable');const r=await fetchImpl(`${origins[region]}/sellers/v1/marketplaceParticipations`,{method:'GET',redirect:'error',headers:{'x-amz-access-token':token,accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`Amazon read failed (${r.status})`);const body=await boundedJson(r);if(!Array.isArray(body.payload)||body.payload.length>100||body.payload.some(p=>typeof p.marketplace?.id!=='string'||!p.marketplace.id||typeof p.participation?.isParticipating!=='boolean'))throw Error('Amazon participation response invalid');return {ok:true,read_only:true,evidence_level:fetchImpl===fetch?'live-read':'fixture',marketplaces:body.payload.map(p=>({id:p.marketplace?.id,participating:p.participation?.isParticipating})),receipt:r.headers.get('x-amzn-requestid')};}};
}
/** Flipkart seller API inventory read with fixed official API origin; no write method. */
export function createFlipkartReadClient({accessToken,sku,verifiedContractEvidence,fetchImpl=fetch}) {
 if(!verifiedContractEvidence||typeof accessToken!=='function'||typeof sku!=='string'||!sku)throw Error('Trusted Flipkart configuration required');
 return {async test(){const token=await accessToken();if(!token)throw Error('Flipkart credentials unavailable');const r=await fetchImpl(`https://api.flipkart.net/sellers/v3/listings/${encodeURIComponent(sku)}`,{method:'GET',redirect:'error',headers:{authorization:`Bearer ${token}`,accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`Flipkart read failed (${r.status})`);await boundedJson(r);return {ok:true,read_only:true,evidence_level:fetchImpl===fetch?'live-read':'fixture',receipt:r.headers.get('x-request-id')};}};
}
