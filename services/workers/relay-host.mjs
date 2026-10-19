import {setTimeout as delay} from 'node:timers/promises';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** Internal composition only: organization discovery is a trusted server dependency.
 * Relays own tenant transactions, containment, receipt validation and durable ACKs.
 * No endpoint, implicit tenant scan, credentials, or live client is constructed here.
 */
export function createRelayHost({listOrganizations,relays,intervalMs=1000}){
 if(typeof listOrganizations!=='function'||!relays||Array.isArray(relays)||!Object.keys(relays).length||Object.values(relays).some(fn=>typeof fn!=='function'))throw Error('Trusted organization discovery and named relays required');
 if(!Number.isSafeInteger(intervalMs)||intervalMs<1||intervalMs>3600000)throw Error('Invalid relay interval');
 const configured=Object.entries(relays);let active=false,loopActive=false;
 async function runOnce({signal}={}){
  if(active)throw Error('Relay host run already active');
  active=true;
  try{
   signal?.throwIfAborted();const organizations=await listOrganizations({signal});
   if(!Array.isArray(organizations)||organizations.length>200||organizations.some(org=>typeof org!=='string'||!uuid.test(org)))throw Error('Invalid organization discovery result');
   const results=[];
   for(const organization_id of new Set(organizations.map(org=>org.toLowerCase()))){
    for(const [name,relay] of configured){signal?.throwIfAborted();const result=await relay({organization_id});results.push({organizationId:organization_id,relay:name,result});}
   }
   return results;
  }finally{active=false;}
 }
 async function run({signal}={}){
  if(!signal||typeof signal.throwIfAborted!=='function')throw Error('AbortSignal required for relay loop');
  if(loopActive)throw Error('Relay host loop already active');loopActive=true;
  try{while(!signal.aborted){await runOnce({signal});await delay(intervalMs,undefined,{signal});}}
  catch(error){if(!signal.aborted||error?.name!=='AbortError')throw error;}
  finally{loopActive=false;}
 }
 return {runOnce,run};
}
