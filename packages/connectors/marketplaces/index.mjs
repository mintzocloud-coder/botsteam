export {createAmazonOperationalReadClient} from './amazon-reads.mjs';
/** Trusted adapter contract. No caller-provided URLs, credentials or verified identity. */
export function createFixtureMarketplaceAdapter({seller_id='fixture-seller',marketplace_id='fixture-marketplace'}={}) {
 return Object.freeze({evidence_level:'fixture',async beginAuthorization({state}) {return {authorization_url:`https://fixture.invalid/authorize?state=${encodeURIComponent(state)}`};},async completeAuthorization({code}) {if(code!=='fixture-authorized')throw Error('Authorization rejected');return {seller_id,marketplace_id,evidence_level:'fixture',receipt:'fixture-consent'};},async observe(){return {healthy:true,evidence_level:'fixture',receipt:'fixture-read-only-observation'};},async revoke(){return {revoked:true,evidence_level:'fixture'};},async test(){return {ok:true,read_only:true,evidence_level:'fixture',receipt:'fixture-read-test'};}});
}
/** Amazon SP-API read-only client. Token refresh belongs to a server credential vault.
 * API path: Sellers API v1 getMarketplaceParticipations. Live OAuth is separately unverified.
 */
export function createAmazonReadClient({region,accessToken,fetchImpl=fetch}) {
 const origins={NA:'https://sellingpartnerapi-na.amazon.com',EU:'https://sellingpartnerapi-eu.amazon.com',FE:'https://sellingpartnerapi-fe.amazon.com'};
 if(!origins[region]||typeof accessToken!=='function')throw Error('Trusted Amazon configuration required');
 return {async test(){const token=await accessToken();if(!token)throw Error('Amazon credentials unavailable');const r=await fetchImpl(`${origins[region]}/sellers/v1/marketplaceParticipations`,{headers:{'x-amz-access-token':token,accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`Amazon read failed (${r.status})`);const body=await r.json();if(!Array.isArray(body.payload))throw Error('Amazon participation response invalid');return {ok:true,read_only:true,evidence_level:'live-read',marketplaces:body.payload.map(p=>({id:p.marketplace?.id,participating:p.participation?.isParticipating})),receipt:r.headers.get('x-amzn-requestid')};}};
}
/** Flipkart seller API inventory read with fixed official API origin; no write method. */
export function createFlipkartReadClient({accessToken,sku,verifiedContractEvidence,fetchImpl=fetch}) {
 if(!verifiedContractEvidence||typeof accessToken!=='function'||typeof sku!=='string'||!sku)throw Error('Trusted Flipkart configuration required');
 return {async test(){const token=await accessToken();if(!token)throw Error('Flipkart credentials unavailable');const r=await fetchImpl(`https://api.flipkart.net/sellers/v3/listings/${encodeURIComponent(sku)}`,{headers:{authorization:`Bearer ${token}`,accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`Flipkart read failed (${r.status})`);await r.json();return {ok:true,read_only:true,evidence_level:'live-read',receipt:r.headers.get('x-request-id')};}};
}
