import {createHash} from 'node:crypto';
import {parse} from 'csv-parse/sync';
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const privacy=value=>Array.isArray(value)?value.map(privacy):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,/email|phone|address|token|password/i.test(key)?'[REDACTED]':privacy(v)])):value;
function validateShape(value,depth=0){
  if(depth>20)throw new HttpError(400,'Input nesting limit exceeded');
  if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){
    if(['__proto__','constructor','prototype'].includes(key))throw new HttpError(400,'Unsafe object key');
    validateShape(child,depth+1);
  }
}
async function readJson(request,maxBytes){
  const length=request.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes))throw new HttpError(413,'Request exceeds byte limit');
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''))throw new HttpError(415,'JSON content type required');
  const reader=request.body?.getReader();if(!reader)throw new HttpError(400,'Body required');
  const chunks=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw new HttpError(413,'Request exceeds byte limit');}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new HttpError(400,'Invalid JSON');}
  if(!body||Array.isArray(body)||typeof body!=='object')throw new HttpError(400,'Object body required');validateShape(body);return body;
}
function leadCsv(csv){
  if(typeof csv!=='string')throw new HttpError(400,'CSV string required');
  const rows=parse(csv,{bom:true,max_record_size:8192,skip_empty_lines:true,relax_column_count:false});
  if(rows.length<2||rows.length>501)throw new HttpError(400,'CSV requires 1 to 500 leads');
  const header=rows.shift();if(new Set(header).size!==header.length||!header.includes('name')||!header.includes('email')||header.some(h=>!['name','email'].includes(h)))throw new HttpError(400,'CSV header must be name,email');
  return rows.map(values=>{if(values.some(v=>v.length>4096||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v)))throw new HttpError(400,'Invalid CSV field');return Object.fromEntries(header.map((h,i)=>[h,values[i]]));});
}
/** Fetch-compatible HTTP draft adapter. Every resolver is server owned. No dispatch route exists.
 * authenticate must validate credentials/CSRF as applicable; never use posted tenant/scopes.
 * resolveSource must load a persisted source grant for the authenticated principal.
 */
export function createBusinessHttpHandler({authenticate,resolveWorkspace,resolveSource,resolveRecordSource,resolveMember,maxBytes=65536,allowedOrigins=[]}){
  if([authenticate,resolveWorkspace,resolveSource].some(fn=>typeof fn!=='function'))throw Error('Server authentication/workspace/source resolvers required');
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>1048576)throw Error('Invalid request limit');
  return async request=>{
    const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    let principal;
    const respond=(status,body)=>new Response(JSON.stringify(principal?.scopes?.includes('business:pii')?body:privacy(body)),{status,headers});
    try{
      const origin=request.headers.get('origin');if(origin&&!allowedOrigins.includes(origin))throw new HttpError(403,'Origin denied');
      try{principal=await authenticate(request);}catch{throw new HttpError(401,'Unauthorized');}
      if(principal?.authenticated!==true||!principal.tenantId||!principal.actorId)throw new HttpError(401,'Unauthorized');
      const path=new URL(request.url).pathname;
      const comparing=request.method==='GET'&&path==='/business/finance/compare';
      const exporting=request.method==='GET'&&/^\/business\/export\/[a-zA-Z0-9-]+$/.test(path);
      const resourceKinds={campaigns:'marketing.campaign',support:'support.response',office:'office.draft',finance:'finance.report',industry:'industry.workflow',records:null};
      const segments=path.startsWith('/business/')?path.slice(10).split('/'):[];
      if(segments[0]==='records'&&segments.length>=2&&Object.hasOwn(resourceKinds,segments[1])&&segments[1]!=='records')segments.shift();
      const caseTransition=request.method==='POST'&&segments.length===3&&segments[0]==='support'&&['resolve','reopen'].includes(segments[2]);
      const recordWrite=request.method==='POST'&&segments.length===3&&segments[2]==='update'&&['campaigns','support','office'].includes(segments[0]);
      const industryRead=request.method==='GET'&&segments[0]==='industry'&&((segments[1]==='packs'&&segments.length===2)||(segments[1]==='configurations'&&[2,3].includes(segments.length)));
      const industryConfigure=request.method==='POST'&&segments[0]==='industry'&&segments[1]==='packs'&&segments[3]==='configurations'&&segments.length===4;
      const industryRun=request.method==='POST'&&segments[0]==='industry'&&segments[1]==='configurations'&&segments[3]==='run'&&segments.length===4;
      const reading=request.method==='GET'&&(segments[0]==='leads'||Object.hasOwn(resourceKinds,segments[0]))&&segments.length<=2;
      const leadWrite=request.method==='POST'&&segments[0]==='leads'&&(segments.length===1||(segments.length===3&&['update','archive'].includes(segments[2])));
      const routes=['leads/plan','leads/import','campaign','support','office','finance','finance/reports','industry'];
      const route=path.startsWith('/business/')?path.slice(10):'';
      if(!industryRead&&!industryConfigure&&!industryRun&&!comparing&&!exporting&&!reading&&!leadWrite&&!recordWrite&&!caseTransition&&(!routes.includes(route)||request.method!=='POST'))throw new HttpError(404,'Route unavailable');
      const permission=industryRead||comparing||exporting||reading?'business:read':'business:write';
      if(!principal.scopes?.includes(permission)||!principal.productRights?.includes('ai-staff'))throw new HttpError(403,'Permission denied');
      const workspace=await resolveWorkspace(principal);
      if(workspace.tenantId!==principal.tenantId)throw new HttpError(403,'Tenant denied');
      if(industryRead){if(segments[1]==='packs')return respond(200,{items:workspace.industryPacks()});try{if(segments.length===2)return respond(200,{items:workspace.list('industry.configuration',principal.tenantId)});const config=workspace.read(segments[2],principal.tenantId);if(config.kind!=='industry.configuration')throw Error('kind mismatch');return respond(200,config);}catch{throw new HttpError(404,'Configuration unavailable');}}
      if(comparing){
        const query=new URL(request.url).searchParams;const baselineId=query.get('baselineId'),currentId=query.get('currentId');if(!baselineId||!currentId||query.getAll('baselineId').length!==1||query.getAll('currentId').length!==1)throw new HttpError(400,'Baseline and current IDs required');
        if(typeof resolveRecordSource!=='function')throw new HttpError(403,'Record source denied');
        for(const id of [baselineId,currentId]){let record;try{record=workspace.read(id,principal.tenantId);}catch{throw new HttpError(404,'Record unavailable');}if(record.kind!=='finance.report')throw new HttpError(404,'Record unavailable');const grant=await resolveRecordSource(principal,{id:record.source.id,revision:record.source.revision});if(grant?.authorized!==true||grant.id!==record.source.id||grant.revision!==record.source.revision||(grant.tenantId&&grant.tenantId!==principal.tenantId))throw new HttpError(403,'Record source denied');}
        return respond(200,workspace.compareFinance(baselineId,currentId,principal.tenantId));
      }
      if(exporting){headers['content-disposition']='attachment; filename="business-evidence.json"';let record;try{record=workspace.read(path.split('/').at(-1),principal.tenantId);}catch{throw new HttpError(404,'Record unavailable');}return respond(200,record);}
      if(reading){try{if(segments[0]==='leads')return respond(200,segments[1]?workspace.lead(segments[1],principal.tenantId):{items:workspace.leads(principal.tenantId)});const kind=resourceKinds[segments[0]];if(segments[1]){const record=workspace.read(segments[1],principal.tenantId);if(kind&&record.kind!==kind)throw Error('kind mismatch');return respond(200,record);}return respond(200,{items:workspace.list(kind,principal.tenantId)});}catch{throw new HttpError(404,'Record unavailable');}}
      const body=await readJson(request,maxBytes);
      if(typeof body.sourceId!=='string'||!body.sourceId)throw new HttpError(400,'Source ID required');
      const sourcePayload=route==='leads/import'?body.csv:{input:body.input,...(route==='office'?{calendar:body.calendar??[]}:{})};
      const contentHash=createHash('sha256').update(JSON.stringify(sourcePayload)??'null').digest('hex');
      const source=await resolveSource(principal,body.sourceId,{operation:route,contentHash});
      if(source?.authorized!==true||source.id!==body.sourceId||source.contentHash!==contentHash||(source.tenantId&&source.tenantId!==principal.tenantId))throw new HttpError(403,'Source denied');
      let recordSource;
      if(industryRun){let config;try{config=workspace.read(segments[2],principal.tenantId);if(config.kind!=='industry.configuration')throw Error('kind mismatch');}catch{throw new HttpError(404,'Configuration unavailable');}if(body.input?.configurationId!==config.id||body.input?.configurationRevision!==config.revision)throw new HttpError(409,'Configuration changed; reload and retry');if(typeof resolveRecordSource!=='function')throw new HttpError(403,'Record source denied');recordSource=await resolveRecordSource(principal,{id:config.source.id,revision:config.source.revision});if(recordSource?.authorized!==true||recordSource.id!==config.source.id||recordSource.revision!==config.source.revision||(recordSource.tenantId&&recordSource.tenantId!==principal.tenantId))throw new HttpError(403,'Record source denied');}

      if(caseTransition||recordWrite||(leadWrite&&segments.length===3)){
        let existing;try{existing=(caseTransition||recordWrite)?workspace.read(segments[1],principal.tenantId):workspace.lead(segments[1],principal.tenantId);}catch{throw new HttpError(404,'Record unavailable');}
        if((caseTransition||(recordWrite&&segments[0]==='support'))&&typeof resolveRecordSource!=='function')throw new HttpError(403,'Record source denied');
        if(resolveRecordSource){recordSource=await resolveRecordSource(principal,{id:existing.source.id,revision:existing.source.revision});if(recordSource?.authorized!==true||recordSource.id!==existing.source.id||recordSource.revision!==existing.source.revision||(recordSource.tenantId&&recordSource.tenantId!==principal.tenantId))throw new HttpError(403,'Record source denied');}
      }
      if(recordWrite&&segments[0]==='support'&&body.input?.changes?.assignee!==undefined){
        const memberId=body.input.changes.assignee;
        if(typeof memberId!=='string'||!memberId.trim()||typeof resolveMember!=='function')throw new HttpError(403,'Current workspace member required');
        const member=await resolveMember(principal,memberId);if(member?.active!==true||member.id!==memberId||member.tenantId!==principal.tenantId)throw new HttpError(403,'Current workspace member required');
      }
      let result;
      if(industryConfigure)result=workspace.configureIndustry(source,segments[2],body.input);
      else if(industryRun)result=workspace.runIndustry(source,segments[2],body.input,recordSource);
      else if(caseTransition){try{result=workspace.transitionSupport(source,segments[1],body.input,segments[2],recordSource);}catch(error){if(/stale version/.test(error.message))throw new HttpError(409,'Record changed; reload and retry');if(/source denied/i.test(error.message))throw new HttpError(403,'Record source denied');if(/transition/.test(error.message))throw new HttpError(409,'Case transition unavailable');throw error;}}
      else if(recordWrite){try{result=workspace.updateRecord(source,segments[1],body.input?.expectedRevision,body.input?.changes,resourceKinds[segments[0]],recordSource);}catch(error){if(/stale version/.test(error.message))throw new HttpError(409,'Record changed; reload and retry');if(/source denied/i.test(error.message))throw new HttpError(403,'Record source denied');throw error;}}
      else if(leadWrite){try{result=segments.length===1?workspace.createLead(source,body.input):workspace.updateLead(source,segments[1],body.input?.expectedRevision,segments[2]==='archive'?{archived:true}:body.input?.changes,recordSource);}catch(error){if(/stale version/.test(error.message))throw new HttpError(409,'Lead changed; reload and retry');if(/source denied/i.test(error.message))throw new HttpError(403,'Lead source denied');throw error;}}
      else if(route==='leads/import')result=workspace.importLeads(source,leadCsv(body.csv));
      else if(route==='leads/plan'){const lead=workspace.lead(body.input.recordId,principal.tenantId);if(lead.source.id!==source.id||lead.source.revision!==source.revision)throw new HttpError(403,'Lead source denied');result=workspace.planLead(body.input.recordId,body.input.expectedRevision,body.input.changes);}
      else if(route==='support')result=workspace.support(source,body.input.case,body.input.orders,body.input.policies,{canViewPii:principal.scopes.includes('business:pii')});
      else if(route==='finance/reports')result=workspace.financeReport(source,body.input);
      else if(route==='office')result=workspace.office(source,body.input,body.calendar??[]);
      else result=workspace[route](source,body.input);
      return respond(201,result);
    }catch(error){return respond(error instanceof HttpError?error.status:400,{error:error instanceof HttpError?error.message:'Invalid business request'});}
  };
}
