import { createServer } from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { commandSchema, assertPrincipal, DomainError, responseError } from '../../packages/contracts/index.mjs';
// Explicit non-production memory repository. Runtime identity is always injected;
// no bearer token or client header is itself treated as an authenticated identity.
export function createApi({sessionResolver=async()=>null, repository={tasks:new Map(),keys:new Map()},clock=()=>new Date()}={}){
 return createServer(async(req,res)=>{
  const requestId=randomUUID();res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');res.setHeader('x-content-type-options','nosniff');
  const send=(status,data)=>{res.writeHead(status);res.end(JSON.stringify(data));};
  try{
   const path=new URL(req.url,'http://localhost').pathname;
   if(path==='/healthz'&&req.method==='GET')return send(200,{data:{status:'ok',mode:'non-production'},request_id:requestId});
   const session=await sessionResolver(req);
   const principal=assertPrincipal(session,req.headers['x-organization-id']??session?.organization_id);
   const envelope=data=>({data,request_id:requestId,observed_at:clock().toISOString(),evidence_refs:[]});
   if(path==='/api/v1/session'&&req.method==='GET')return send(200,envelope({...principal,...(typeof session.session_id==='string'&&session.session_id.length>0&&session.session_id.length<=200?{session_id:session.session_id}:{})}));
   if(path==='/api/v1/tasks'&&req.method==='GET')return send(200,envelope(repository.list?await repository.list(principal):[...repository.tasks.values()].filter(t=>t.organization_id===principal.organization_id)));
   if(path==='/api/v1/tasks'&&req.method==='POST'){
    if(!principal.product_rights.includes('ai-staff'))throw new DomainError('FORBIDDEN','AI Staff entitlement required');
    if(!['Owner','Organization Admin','Operator'].includes(principal.role))throw new DomainError('FORBIDDEN','Task creation denied');
    if(!req.headers['content-type']?.startsWith('application/json'))throw new DomainError('INVALID_REQUEST','JSON required','user-correction');
    let chunks=[],size=0;for await(const chunk of req){chunks.push(chunk);size+=chunk.length;if(size>65536)throw new DomainError('PAYLOAD_TOO_LARGE','Request too large','user-correction');}
    let parsed;try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{throw new DomainError('INVALID_REQUEST','Invalid JSON','user-correction');}
    const checked=commandSchema.safeParse(parsed);if(!checked.success)throw new DomainError('INVALID_REQUEST','Invalid command','user-correction');
    const cmd=checked.data;
    if(typeof cmd.payload.objective!=='string'||!cmd.payload.objective.trim()||cmd.payload.objective.length>4000)throw new DomainError('INVALID_REQUEST','Objective required','user-correction');
    if(repository.accept){const task=await repository.accept(principal,cmd);return send(202,{...envelope(task),task_id:task.id,entity_revision:task.revision});}
    const key=JSON.stringify([principal.organization_id,principal.user_id,'task.create',cmd.idempotency_key]);
    const hash=createHash('sha256').update(JSON.stringify(cmd.payload)).digest('hex');const previous=repository.keys.get(key);
    if(previous){if(previous.hash!==hash)throw new DomainError('IDEMPOTENCY_CONFLICT','Key was used with a different payload');return send(202,{...envelope(repository.tasks.get(previous.id)),task_id:previous.id});}
    const task={id:randomUUID(),organization_id:principal.organization_id,actor_id:principal.user_id,objective:cmd.payload.objective,state:'queued',revision:1,created_at:clock().toISOString(),execution_mode:'fixture-pending-worker'};
    repository.tasks.set(task.id,task);repository.keys.set(key,{hash,id:task.id});return send(202,{...envelope(task),task_id:task.id,entity_revision:1});
   }
   const match=/^\/api\/v1\/tasks\/([^/]+)$/.exec(path);
   if(match&&req.method==='GET'){const task=repository.get?await repository.get(principal,match[1]):repository.tasks.get(match[1]);if(!task||task.organization_id!==principal.organization_id)throw new DomainError('NOT_FOUND','Task not found');return send(200,envelope(task));}
   throw new DomainError('NOT_FOUND','Route not found');
  }catch(error){const status={UNAUTHENTICATED:401,FORBIDDEN:403,NOT_FOUND:404,INVALID_REQUEST:400,PAYLOAD_TOO_LARGE:413,IDEMPOTENCY_CONFLICT:409}[error.code]??500;send(status,responseError(error,requestId));}
 });
}
