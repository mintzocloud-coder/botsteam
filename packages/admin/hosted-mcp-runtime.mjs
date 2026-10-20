import {ToolRegistry} from '../../services/gateway/index.js';
import {createCustomerMcpService} from '../../services/gateway/customer-mcp.js';
import {createMarketplaceReadTools,amazonParticipationReadContract,amazonInventoryReadContract,amazonListingReadContract} from '../../services/gateway/marketplace-read.js';
import {createMcpReadMetering} from '../integration-control/read-metering.mjs';
import {createScopedMarketplaceReadClientResolver} from '../integration-control/credentials.mjs';
import {createAmazonReadClient,createAmazonOperationalReadClient} from '../connectors/marketplaces/index.mjs';
import {createPublishedRegistryResolver} from './published-registry.mjs';
import {releaseDigest,assertRuntimeAllowed} from './controls.mjs';
import {readEntitlementsInTransaction} from '../billing/index.mjs';
const contracts=[amazonParticipationReadContract,amazonInventoryReadContract,amazonListingReadContract];
const scopes=['marketplace:read','inventory:read','catalog:read'];
const denied=()=>{throw Error('Current hosted MCP authority denied');};
/** Server-only composition. Callbacks are trusted SQL/vault adapters, never HTTP input.
 * Publication tool schemaHash is releaseDigest(inputSchema); risk is read. Every
 * selected publication requires explicit tenantIds and current independent evidence.
 * The connector publication hostedReadQuota must contain approved:true, version,
 * windowSeconds and maxCalls; no quota defaults are inferred.
 * fetchImpl is only for diagnostic fixtures; injected responses are marked fixture.
 */
export async function createHostedMcpRuntime({pool,adminDb,organizationId,slotId,resource,issuer,keySet,grantStore,tokenActive,toolIds,loadCredentialReference,readVault,fetchImpl=fetch,clock=Date.now,allowedHosts,allowedOrigins=[]}) {
 if(!pool?.connect||!adminDb?.query||![loadCredentialReference,readVault,clock].every(f=>typeof f==='function')||!Array.isArray(toolIds)||!toolIds.length||new Set(toolIds).size!==toolIds.length)throw Error('Explicit hosted MCP server dependencies required');
 const selected=toolIds.map(id=>{const c=contracts.find(c=>c.id===id);if(!c)throw Error('Unsupported hosted MCP read');return c;});
 const publications=createPublishedRegistryResolver({db:adminDb,now:()=>new Date(clock()),});
 const currentPublications=async region=>{
  await assertRuntimeAllowed(adminDb,{organizationId});
  const [providers,connectors,tools]=await Promise.all(['providers','mcp','tools'].map(kind=>publications.list({kind,organizationId})));
  const provider=providers.filter(p=>p.id==='amazon'||p.connectorId==='amazon');
  const connector=connectors.filter(p=>p.connectorId==='amazon');
  if(provider.length!==1||connector.length!==1||region&&(!provider[0].regions?.includes(region)||!connector[0].regions?.includes(region)))denied();
  for(const c of selected){const rows=tools.filter(t=>t.toolId===c.id&&t.connectorId==='amazon');const t=rows[0];if(rows.length!==1||t.version!==c.version||t.risk!=='read'||t.scope!==scopes[contracts.indexOf(c)]||t.schemaHash!==releaseDigest(c.inputSchema))denied();}
  // The general registry permits global releases; hosted execution requires explicit tenant publication.
  for(const [kind,entries] of [['providers',provider],['mcp',connector],['tools',tools.filter(t=>selected.some(c=>c.id===t.toolId))]])for(const entry of entries){
   const row=(await adminDb.query("SELECT body FROM botsteam_admin.resources WHERE section=$1 AND id=$2 AND state='published'",[`registry:${kind}`,entry.id])).rows[0];
   if(!Array.isArray(row?.body?.tenantIds)||!row.body.tenantIds.includes(organizationId))denied();
  }
  const quotaRow=(await adminDb.query("SELECT body,created_by,reviewer FROM botsteam_admin.resources WHERE section='registry:mcp' AND id=$1 AND state='published'",[connector[0].id])).rows[0];
  const b=quotaRow?.body;
  if(!b||String(b.version)!==connector[0].version||!Array.isArray(b.tenantIds)||!b.tenantIds.includes(organizationId)||!quotaRow.reviewer||quotaRow.reviewer===quotaRow.created_by||!Array.isArray(b.evidence)||!b.evidence.length)denied();
  for(const e of b.evidence){const proof=(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];if(!proof||proof.passed!==true||proof.kind!=='mcp'||proof.release_id!==connector[0].id||proof.release_digest!==releaseDigest(b)||!/^[a-f0-9]{64}$/.test(proof.proof_digest)||!proof.verifier_id||[quotaRow.created_by,quotaRow.reviewer].includes(proof.verifier_id)||!Number.isFinite(Date.parse(proof.expires_at))||Date.parse(proof.expires_at)<=clock())denied();}
  return b.hostedReadQuota;
 };
 await currentPublications();
 const registry=new ToolRegistry();for(const c of selected)registry.publish(c);
 const authority=async context=>{
  if(context.organizationId!==organizationId)denied();await currentPublications();
  const {client,userId,slot}=context;
  const member=(await client.query('SELECT id FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2 AND active=true',[organizationId,userId])).rows[0];
  const entitlements=await readEntitlementsInTransaction(client,organizationId);
  const connection=(await client.query("SELECT id FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2 AND state='connected' AND evidence->>'evidence_level'='live-read'",[organizationId,slot.connection_id])).rows[0];
  if(!member||!connection||!entitlements.productRights.includes('hosted-mcp'))denied();
  return {membershipActive:true,providerAuthorized:true,productRights:entitlements.productRights};
 };
 const resolveReadClient=createScopedMarketplaceReadClientResolver({pool,clock,loadCredentialReference,readVault,loadProviderPolicy:async({binding})=>{if(binding.organizationId!==organizationId)denied();await currentPublications(binding.region);return {published:true,readAllowed:true,regions:[binding.region]};},createReadClient:async binding=>{
  const operational=createAmazonOperationalReadClient({...binding,fetchImpl});
  const participation=createAmazonReadClient({...binding,fetchImpl});
  return {...operational,test:async()=>{const result=await participation.test();return {...result,evidence_level:fetchImpl===fetch?'live-read':'fixture'};}};
 }});
 const readMetering=createMcpReadMetering({db:pool,clock:()=>new Date(clock()),resolvePolicy:async context=>{
  const quota=await currentPublications();const rights=await readEntitlementsInTransaction(context.client,organizationId);
  if(!rights.productRights.includes('hosted-mcp')||!quota||quota.approved!==true)denied();
  return {...quota,active:true,hostedMcp:true};
 }});
 const tools=createMarketplaceReadTools({pool,registry,loadCurrentAuthority:authority,resolveReadClient,clock,toolIds:[...toolIds]});
 const handle=createCustomerMcpService({pool,organizationId,slotId,resource,issuer,keySet,grantStore,tokenActive,loadCurrentAuthority:authority,registry,tools,readMetering,allowedHosts,allowedOrigins,clock});
 return Object.freeze({handle,toolIds:Object.freeze([...toolIds])});
}
