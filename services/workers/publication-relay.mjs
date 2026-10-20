import {createPublicationWorker} from '../../packages/commerce/src/publication-worker.js';
import {createRelayHost} from './relay-host.mjs';

/** Server-owned host composition. No discovery, provider, or authority defaults.
 * Discovery is bounded to 200 tenants by createRelayHost; work is sequential and
 * bounded per tenant. Unknown jobs remain reconciliation work and are never reset.
 */
export function createPublicationRelay({db,pool,registry,evaluateCurrentAuthority,resolveAdapter,clock,listOrganizations,assertRuntimeAllowed,intervalMs=1000,maxJobsPerTenant=1}){
 if(typeof db?.transaction!=='function'||typeof pool?.connect!=='function'||typeof registry?.get!=='function'||typeof registry?.validate!=='function')throw Error('Transactional publication storage and tool registry required');
 if(typeof listOrganizations!=='function'||typeof assertRuntimeAllowed!=='function'||typeof evaluateCurrentAuthority!=='function')throw Error('Publication runtime and current authority required');
 if(!Number.isSafeInteger(maxJobsPerTenant)||maxJobsPerTenant<1||maxJobsPerTenant>20)throw Error('Bounded publication batch required');
 const gate=async({organizationId,client,intentId})=>{const result=await assertRuntimeAllowed({organizationId,client,intentId});if(result!==true&&result?.allowed!==true)throw Error('Publication runtime contained');};
 const publication=createPublicationWorker({db,pool,registry,resolveAdapter,clock,evaluateCurrentAuthority:async args=>{await gate({organizationId:args.organizationId,client:args.client,intentId:args.snapshot.intent_id});return evaluateCurrentAuthority(args);}});
 let currentSignal;
 const host=createRelayHost({listOrganizations:async({signal})=>{currentSignal=signal;return listOrganizations({signal});},intervalMs,relays:{publication:async({organization_id})=>{
  const outcomes=[];
  for(let index=0;index<maxJobsPerTenant;index++){
   // A containment decision is also checked transactionally by the journal's
   // current authority adapter before each effect, including after reservation.
   currentSignal?.throwIfAborted();
   await gate({organizationId:organization_id});
   currentSignal?.throwIfAborted();
   const result=await publication.runOne({tenant:organization_id});outcomes.push(result);
   if(['idle','held','unknown'].includes(result.state))break;
  }
  return outcomes;
 }}});
 return {...host,queue:publication.queue};
}

/** Wrap an already configured worker service; runWorkerRuntime manages this
 * combined relay alongside Temporal and aborts it during worker shutdown.
 * Cancellation stops new work and waits for already-dispatched work to settle.
 */
export function createPublicationWorkerHost({workerService,...publicationOptions}){
 if(typeof workerService?.start!=='function'||workerService.relayHost&&typeof workerService.relayHost.run!=='function')throw Error('Configured worker service required');
 const publicationRelay=createPublicationRelay(publicationOptions);
 const original=workerService.relayHost;
 return {...workerService,publicationRelay,relayHost:{async run({signal}={}){
  if(!signal||typeof signal.throwIfAborted!=='function')throw Error('AbortSignal required for publication worker host');
  signal.throwIfAborted();const controller=new AbortController();
  const abort=()=>controller.abort(signal.reason);signal.addEventListener('abort',abort,{once:true});
  const running=[];
  try{
   running.push(publicationRelay.run({signal:controller.signal}));
   if(original)running.push(original.run({signal:controller.signal}));
   await Promise.race(running);
  }finally{
   controller.abort();signal.removeEventListener('abort',abort);await Promise.allSettled(running);
  }
 }}};
}
