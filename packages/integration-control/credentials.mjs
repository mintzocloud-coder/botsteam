import {withTenant} from '../data/index.mjs';
const fields=['organizationId','connectionId','provider','region','sellerId','marketplaceId'];
const matches=(a,b)=>fields.every(key=>typeof a?.[key]==='string'&&a[key]===b[key]);
const denied=()=>{throw Error('Marketplace credentials unavailable; reconnect or contact administrator');};
/** Server-only credential boundary. Loaders read current policy and versioned vault
 * references using the tenant transaction. No HTTP fields are credential authority.
 * readVault returns {binding,reference,refVersion,accessToken,expiresAt}; neither its
 * secret nor its errors are returned to customer routes, evidence, or logs.
 */
export function createScopedMarketplaceReadClientResolver({pool,loadProviderPolicy,loadCredentialReference,readVault,createReadClient,clock=Date.now}) {
 if(!pool?.connect||![loadProviderPolicy,loadCredentialReference,readVault,createReadClient,clock].every(fn=>typeof fn==='function'))throw Error('Trusted credential dependencies required');
 return async input=>{
  if(!fields.every(key=>typeof input?.[key]==='string'&&input[key]))denied();
  const binding=Object.freeze(Object.fromEntries(fields.map(key=>[key,input[key]])));
  const currentReference=async()=>{
   const client=await pool.connect();
   try{return await withTenant(client,binding.organizationId,async c=>{
    const connection=(await c.query('SELECT id,organization_id,integration_id,region,seller_id,marketplace_id,state,evidence FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2',[binding.organizationId,binding.connectionId])).rows[0];
    if(!connection||connection.state!=='connected'||connection.evidence?.evidence_level!=='live-read'||!matches({organizationId:connection.organization_id,connectionId:connection.id,provider:connection.integration_id,region:connection.region,sellerId:connection.seller_id,marketplaceId:connection.marketplace_id},binding))denied();
    const policy=await loadProviderPolicy({client:c,binding});
    if(policy?.published!==true||policy.readAllowed!==true||!policy.regions?.includes(binding.region))denied();
    const ref=await loadCredentialReference({client:c,binding});
    if(!matches(ref?.binding,binding)||typeof ref.reference!=='string'||!ref.reference||typeof ref.refVersion!=='string'||!ref.refVersion||ref.revoked===true)denied();
    return Object.freeze({reference:ref.reference,refVersion:ref.refVersion});
   });}finally{client.release();}
  };
  try {
   await currentReference();
   // The SDK retains a callback, never a cached token. Every credential use reads
   // current connection/policy/reference and fails closed on reconnect or rotation.
   return await createReadClient({...binding,accessToken:async()=>{
    try {
     const ref=await currentReference();
     const secret=await readVault({binding,...ref});
     const fresh=await currentReference();
     const expiry=Date.parse(secret?.expiresAt);
     if(fresh.reference!==ref.reference||fresh.refVersion!==ref.refVersion||!matches(secret?.binding,binding)||secret.reference!==ref.reference||secret.refVersion!==ref.refVersion||typeof secret.accessToken!=='string'||!secret.accessToken||!Number.isFinite(expiry)||expiry<=clock())denied();
     return secret.accessToken;
    }catch{denied();}
   }});
  }catch{denied();}
 };
}
