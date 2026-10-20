const methods=new Set(['GET','HEAD','POST','PUT','PATCH','DELETE']);
const headers=new Set(['content-type','x-organization-id','idempotency-key','x-voice-revision','x-microphone-consent']);
const eligible=path=>(path.startsWith('/api/auth/')||path.startsWith('/api/v1/'))&&!/^\/api\/(?:v1\/admin(?:\/|$)|admin-auth(?:\/|$))/.test(path)&&!/(?:^|\/)(?:mcp|webhooks?|callbacks?)(?:\/|$)/i.test(path);
const vary=(res,value)=>{const previous=String(res.getHeader('vary')||'').split(',').map(v=>v.trim()).filter(Boolean);if(!previous.some(v=>v.toLowerCase()===value.toLowerCase()))previous.push(value);res.setHeader('vary',previous.join(', '));};
/** Credentialed CORS does not authenticate, grant authority or bypass CSRF/session
 * checks. Mount after Host validation and before customer route dispatch. Only exact
 * server-configured HTTPS origins (or explicit loopback HTTP in nonproduction) apply.
 * Admin authentication, admin resources, MCP and webhook/callback routes are excluded. */
export function createCredentialedCustomerCors({allowedOrigins=[],allowLoopbackDevelopment=false}={}){
 if(!Array.isArray(allowedOrigins))throw Error('Exact trusted origins required');
 const trusted=new Set(allowedOrigins.map(value=>{const url=new URL(value),local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);if(url.origin!==value||url.username||url.password||url.protocol!=='https:'&&!(allowLoopbackDevelopment&&local&&url.protocol==='http:'))throw Error('HTTPS or explicit development loopback origin required');return value;}));
 return function customerCors(req,res){
  const path=new URL(req.url,'https://configured.invalid').pathname;if(!eligible(path))return false;
  const origin=req.headers.origin;if(!origin)return false;
  vary(res,'Origin');
  const deny=()=>{res.statusCode=403;res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');res.end(JSON.stringify({error:{code:'CORS_ORIGIN_OR_HEADERS_DENIED'}}));return true;};
  if(typeof origin!=='string'||!trusted.has(origin))return deny();
  if(req.method==='OPTIONS'){
   const method=req.headers['access-control-request-method'],raw=req.headers['access-control-request-headers']||'';
   if(typeof method!=='string'||!methods.has(method)||typeof raw!=='string'||raw.length>1024)return deny();
   const requested=raw.split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
   if(requested.some(value=>!headers.has(value)))return deny();
   res.setHeader('access-control-allow-origin',origin);res.setHeader('access-control-allow-credentials','true');res.setHeader('access-control-allow-methods',[...methods].join(', '));res.setHeader('access-control-allow-headers',requested.join(', '));res.setHeader('access-control-max-age','300');vary(res,'Access-Control-Request-Method');vary(res,'Access-Control-Request-Headers');res.statusCode=204;res.end();return true;
  }
  if(!methods.has(req.method))return deny();
  res.setHeader('access-control-allow-origin',origin);res.setHeader('access-control-allow-credentials','true');return false;
 };
}
