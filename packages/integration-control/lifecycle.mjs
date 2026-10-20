import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {withTenant} from '../data/index.mjs';
export const connectionLifecycleMigration=readFileSync(new URL('./006_connection_lifecycle.sql',import.meta.url),'utf8');
const fail=code=>{throw Object.assign(Error(code),{code,status:409});};
const keys=['organizationId','connectionId','provider','region','sellerId','marketplaceId'];
const matches=(a,b)=>keys.every(k=>a?.[k]===b[k]);
/** Server-injected lifecycle hooks for the existing connection-tests/reconnect routes.
 * authorizeCurrent must re-read membership, product rights and provider consent.
 * No database transaction spans SDK or vault IO. refreshCredential atomically rotates a scoped vault reference, never returns tokens.
 * All evidence is a fixed allowlist: provider errors and secrets are never persisted.
 */
export function createConnectionLifecycle({db,authorizeCurrent,resolveReadClient,refreshCredential}) {
 if(!db||![authorizeCurrent,resolveReadClient,refreshCredential].every(f=>typeof f==='function'))throw Error('Trusted lifecycle dependencies required');
 const transaction=async(principal,work)=>{const c=typeof db.connect==='function'?await db.connect():db;try{return await withTenant(c,principal.organization_id,work);}finally{if(c!==db)c.release();}};
 return async function lifecycle({principal,connectionId,operation,expectedRevision}) {
  if(!['test','refresh'].includes(operation))fail('lifecycle_operation_invalid');
  if(!principal?.organization_id||!principal.user_id)fail('current_authority_denied');
  const read=async client=>{const r=(await client.query('SELECT * FROM botsteam.integration_connections WHERE organization_id=$1 AND id=$2',[principal.organization_id,connectionId])).rows[0];if(!r)fail('connection_not_found');return r;};
  const r=await transaction(principal,async client=>{const row=await read(client);const binding={organizationId:row.organization_id,connectionId:row.id,provider:row.integration_id,region:row.region,sellerId:row.seller_id,marketplaceId:row.marketplace_id};if(await authorizeCurrent({client,principal,binding,operation})!==true)fail('current_authority_denied');return row;});
  if(expectedRevision===undefined||String(expectedRevision)!==String(r.revision))fail('connection_revision_conflict');
  if(r.state!=='connected'||r.evidence?.evidence_level!=='live-read')fail('connection_not_active');
  const binding=Object.freeze({organizationId:r.organization_id,connectionId:r.id,provider:r.integration_id,region:r.region,sellerId:r.seller_id,marketplaceId:r.marketplace_id});
  let outcome='healthy',level='live-read';
  try {
   if(operation==='test'){
    const sdk=await resolveReadClient(binding);const proof=await sdk.test();
    if(proof?.read_only!==true||proof.evidence_level!=='live-read')throw Error('Invalid read evidence');
   } else {
    const refreshed=await refreshCredential({principal,binding,expectedRevision:String(r.revision)});
    if(refreshed?.rotated!==true||!matches(refreshed.binding,binding))throw Error('Invalid credential rotation');
   }
  }catch{outcome=operation==='refresh'?'requires_reauthorization':'unavailable';level='unverified';}
  return transaction(principal,async client=>{
  const current=await read(client);
  if(String(current.revision)!==String(r.revision)||!matches({organizationId:current.organization_id,connectionId:current.id,provider:current.integration_id,region:current.region,sellerId:current.seller_id,marketplaceId:current.marketplace_id},binding)||current.state!==r.state)fail('connection_revision_conflict');
  if(await authorizeCurrent({client,principal,binding,operation})!==true)fail('current_authority_denied');
  const state=outcome==='requires_reauthorization'?'requires-reauthorization':r.state;
  const updated=await client.query('UPDATE botsteam.integration_connections SET state=$4,updated_at=now() WHERE organization_id=$1 AND id=$2 AND revision=$3 RETURNING revision',[r.organization_id,r.id,r.revision,state]);
  if(updated.rows.length!==1)fail('connection_revision_conflict');
  const revision=String(updated.rows[0].revision),id=randomUUID();
  await client.query('INSERT INTO botsteam.connection_health_evidence(id,organization_id,connection_id,connection_revision,actor_id,operation,outcome,evidence_level) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,r.organization_id,r.id,revision,principal.user_id,operation,outcome,level]);
  return {id:r.id,state,revision,health:outcome,evidence_id:id,evidence_level:level,read_only:true};
  });
 };
}
