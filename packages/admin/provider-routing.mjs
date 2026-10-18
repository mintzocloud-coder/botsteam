import {releaseDigest} from './controls.mjs';
const text=x=>typeof x==='string'&&x.length>0&&x.length<=500;
const strings=x=>Array.isArray(x)&&x.every(text);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const deny=()=>{throw Error('Published provider route denied');};
/** Server-only schemas:
 * provider: {version,providerId,credentialVaultRef,regions,dataRestrictions,evidence}
 * model: {version,providerId,modelId,regions,dataRestrictions,kinds,evidence}
 * tenant policy: {active,actorAuthorized,version,allowedProviderIds,allowedModels,
 * allowedRegions,requiredDataRestrictions,routes:[{kind,providerId,modelId,region,
 * providerVersion,modelVersion}],budget:{maxAmount,currency}}.
 * References, publications and policy never come from a request body. */
export function createPublishedProviderRouting({adminDb,loadTenantPolicy,reserveBudget,readVault,createSdkAdapter,now=()=>new Date()}) {
 if(!adminDb?.query||![loadTenantPolicy,reserveBudget,readVault,createSdkAdapter].every(f=>typeof f==='function'))throw Error('Trusted provider routing dependencies required');
 const validPolicy=p=>p?.active===true&&text(p.version)&&[p.allowedProviderIds,p.allowedModels,p.allowedRegions,p.requiredDataRestrictions].every(strings)&&Array.isArray(p.routes);
 async function publications(kind,organization_id){
  const rows=(await adminDb.query("SELECT id,body,created_by,reviewer FROM botsteam_admin.resources WHERE section=$1 AND state='published' ORDER BY id",['registry:'+kind])).rows;
  const accepted=[];const currentTime=new Date(now()).getTime();if(!Number.isFinite(currentTime))deny();
  for(const r of rows){const b=r.body;if(!b||!text(String(b.version??''))||!text(r.reviewer)||r.reviewer===r.created_by||!Array.isArray(b.evidence)||!b.evidence.length||b.tenantIds!==undefined&&(!strings(b.tenantIds)||!b.tenantIds.includes(organization_id)))continue;
   let valid=true;for(const e of b.evidence){if(!text(e?.id)){valid=false;break;}const v=(await adminDb.query('SELECT * FROM botsteam_admin.evidence WHERE id=$1',[e.id])).rows[0];if(!v||v.passed!==true||v.kind!==kind||v.release_id!==r.id||v.release_digest!==releaseDigest(b)||!hash(v.proof_digest)||!text(v.verifier_id)||[r.created_by,r.reviewer].includes(v.verifier_id)||!Number.isFinite(Date.parse(v.expires_at))||Date.parse(v.expires_at)<=currentTime){valid=false;break;}}
   if(valid)accepted.push(r);
  }return accepted;
 }
 async function select({organization_id,actor_id,kind,credential_ref,provider_id}){
  if(!text(organization_id)||!text(kind))deny();
  const policy=await loadTenantPolicy({organization_id,actor_id,kind});if(!validPolicy(policy)||actor_id!==undefined&&policy.actorAuthorized!==true)deny();
  const providers=await publications('providers',organization_id),models=await publications('models',organization_id);
  const candidates=[];
  for(const route of policy.routes){if(kind!=='sdk-dispatch'&&route.kind!==kind||provider_id&&route.providerId!==provider_id)continue;
   const ps=providers.filter(r=>r.body.providerId===route.providerId&&String(r.body.version)===String(route.providerVersion));const ms=models.filter(r=>r.body.providerId===route.providerId&&r.body.modelId===route.modelId&&String(r.body.version)===String(route.modelVersion));if(ps.length!==1||ms.length!==1)continue;
   const p=ps[0].body,m=ms[0].body;
   if(!text(route.kind)||!text(route.region)||!text(route.modelId)||!strings(p.regions)||!strings(m.regions)||!strings(p.dataRestrictions)||!strings(m.dataRestrictions)||!strings(m.kinds)||!m.kinds.includes(route.kind)||!/^vault:[a-zA-Z0-9/_:.\-]+@[a-zA-Z0-9_.\-]+$/.test(p.credentialVaultRef??'')||credential_ref&&credential_ref!==p.credentialVaultRef)continue;
   if(!policy.allowedProviderIds.includes(route.providerId)||!policy.allowedModels.includes(route.modelId)||!policy.allowedRegions.includes(route.region)||!p.regions.includes(route.region)||!m.regions.includes(route.region)||policy.requiredDataRestrictions.some(x=>!p.dataRestrictions.includes(x)||!m.dataRestrictions.includes(x)))continue;
   candidates.push({policy,route,provider:p,model:m});
  }
  if(!candidates.length||kind!=='sdk-dispatch'&&candidates.length!==1)deny();return candidates;
 }
 return {
 async resolveRoute({organization_id,actor_id,kind}){
  if(!text(actor_id))deny();const [{policy,route,provider}]=await select({organization_id,actor_id,kind});
  if(!Number.isSafeInteger(policy.budget?.maxAmount)||policy.budget.maxAmount<1||!text(policy.budget.currency))deny();
  const binding={organization_id,actor_id,provider_id:route.providerId,model:route.modelId,region:route.region,policy_version:policy.version,kind,maxAmount:policy.budget.maxAmount,currency:policy.budget.currency};
  const reservation=await reserveBudget(binding);
  if(reservation?.authorized!==true||!text(reservation.id)||['organization_id','actor_id','provider_id','model','region','policy_version','kind','maxAmount','currency'].some(k=>reservation[k]!==binding[k]))deny();
  return {credential_ref:provider.credentialVaultRef,provider_id:route.providerId,model:route.modelId,region:route.region,budget_reservation_id:reservation.id,version:JSON.stringify([policy.version,route.providerVersion,route.modelVersion]),grant:{organizationId:organization_id,providerIds:[route.providerId],models:[route.modelId],regions:[route.region],reservationIds:[reservation.id]}};
 },
 async resolveSdkAdapter({credential_ref,organization_id,provider_id,actor_id}){
  if(!text(actor_id))deny();
  const candidates=await select({organization_id,provider_id,credential_ref,actor_id,kind:'sdk-dispatch'});
  const secret=await readVault({credential_ref,organization_id,provider_id});if(!secret)deny();
  const sdk=await createSdkAdapter({provider_id,credential_ref,secret});if(sdk?.id!==provider_id||typeof sdk.generate!=='function')deny();
  const models=[...new Set(candidates.map(x=>x.route.modelId))],regions=[...new Set(candidates.map(x=>x.route.region))];
  return {id:provider_id,models,regions,live:sdk.live===true,async generate(request){
   const fresh=await select({organization_id,provider_id,credential_ref,actor_id,kind:'sdk-dispatch'});if(!fresh.some(x=>x.route.modelId===request.model&&x.route.region===request.region))deny();
   return sdk.generate({model:request.model,region:request.region,messages:request.messages});
  }};
 }
 };
}
