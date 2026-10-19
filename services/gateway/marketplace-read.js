import {withTenant} from '../../packages/data/index.mjs';
import {loadCurrentAccountSlots} from '../../packages/integration-control/slots.mjs';

export const amazonParticipationReadContract=Object.freeze({id:'amazon.marketplace-participations.read',version:'1',provider:'amazon',risk:'read',schemaVersion:'1',inputSchema:{type:'object',additionalProperties:false}});
const scope='marketplace:read';
const deny=()=>{throw Error('Current marketplace read authority denied');};
/** Server-only SDK resolver; credential lookup happens only after current SQL authority.
 * resolveReadClient receives immutable server identities, never MCP payload fields.
 * It may return createAmazonReadClient from packages/connectors/marketplaces.
 */
export function createMarketplaceReadTools({pool,registry,loadCurrentAuthority,resolveReadClient,clock=Date.now}) {
 if(!pool?.connect||!registry?.get||typeof loadCurrentAuthority!=='function'||typeof resolveReadClient!=='function')throw Error('Trusted marketplace read dependencies required');
 const contract=amazonParticipationReadContract;
 return [{toolId:contract.id,version:contract.version,schemaVersion:contract.schemaVersion,name:'amazon_marketplace_participations_read',scope,description:'Read Amazon participation for the authorized account marketplace.',adapter:async(payload,context)=>{
  if(!payload||Object.keys(payload).length||!context?.organizationId||!context.principalId||!context.grantId||!context.slotId||context.provider!=='amazon')deny();
  const currentBinding=async()=>{
   const client=await pool.connect();
   try{return await withTenant(client,context.organizationId,async c=>{
   const grant=(await c.query('SELECT * FROM botsteam.oauth_grants WHERE organization_id=$1 AND id=$2 AND user_id=$3 AND revoked_at IS NULL AND expires_at>$4',[context.organizationId,context.grantId,context.principalId,new Date(clock()).toISOString()])).rows[0];
   if(!grant||grant.id!==context.grantId||!Array.isArray(grant.account_ids)||!Array.isArray(grant.scopes)||!Array.isArray(grant.tool_versions)||grant.organization_id!==context.organizationId||grant.user_id!==context.principalId||!grant.scopes?.includes(scope)||!grant.tool_versions?.includes(`${contract.id}@${contract.version}`))deny();
   const slots=await loadCurrentAccountSlots({client:c,organization_id:context.organizationId,account_ids:grant.account_ids});
   const slot=slots.find(s=>s.id===context.slotId&&s.provider==='amazon');if(!slot||!grant.account_ids.includes(slot.connection_id))deny();
   const connection=(await c.query("SELECT id,region,seller_id,marketplace_id,integration_id FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 AND state='connected' AND evidence->>'evidence_level'='live-read'",[context.organizationId,slot.connection_id])).rows[0];
   if(!connection||connection.id!==slot.connection_id||connection.integration_id!=='amazon'||connection.seller_id!==slot.verified_seller_id||connection.marketplace_id!==slot.marketplace_id||!['NA','EU','FE'].includes(connection.region))deny();
   const authority=await loadCurrentAuthority({client:c,organizationId:context.organizationId,userId:context.principalId,slot,grant});
   const published=registry.get(contract.id,contract.version);
   if(authority?.membershipActive!==true||authority.providerAuthorized!==true||!authority.productRights?.includes('hosted-mcp')||!published?.published||published.risk!=='read'||published.provider!=='amazon'||published.schemaVersion!==contract.schemaVersion)deny();
   return Object.freeze({organizationId:context.organizationId,connectionId:connection.id,provider:'amazon',region:connection.region,sellerId:connection.seller_id,marketplaceId:connection.marketplace_id});
   });}finally{client.release();}
  };
   const binding=await currentBinding();
   const sdk=await resolveReadClient(binding);
   if(typeof sdk?.test!=='function')deny();
   // Credential resolution can await vault IO. Recheck current authority afterward,
   // and finish/release that transaction before the provider read begins.
   const fresh=await currentBinding();
   if(Object.keys(binding).some(key=>fresh[key]!==binding[key]))deny();
   const result=await sdk.test();
   if(result?.ok!==true||result.read_only!==true||!['fixture','live-read'].includes(result.evidence_level)||!Array.isArray(result.marketplaces))throw Error('Marketplace read response invalid');
   const marketplaces=result.marketplaces.filter(m=>m.id===binding.marketplaceId).map(m=>{if(typeof m.participating!=='boolean')throw Error('Marketplace participation invalid');return {id:m.id,participating:m.participating};});
   return {ok:true,read_only:true,evidence_level:result.evidence_level,marketplaces,receipt:typeof result.receipt==='string'?result.receipt:null};
 }}];
}
