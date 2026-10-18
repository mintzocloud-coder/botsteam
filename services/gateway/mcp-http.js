import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { parseStrict } from '../../packages/policy/index.mjs';
async function boundedBytes(stream,maximum){if(!stream)return new Uint8Array();const reader=stream.getReader();const chunks=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maximum){await reader.cancel();throw Error('body-limit');}chunks.push(value);}const result=new Uint8Array(total);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}return result;}finally{reader.releaseLock();}}
/** Stateless nonproduction MCP binding. authenticate MUST validate issuer/audience/expiry
 * and load server-owned grants. This module does not implement or claim OAuth conformance. */
export function createMcpHttpHandler({gateway,authenticate,tools,allowedOrigins=[],allowedHosts=['localhost','127.0.0.1','[::1]'],maxRequestBytes=65536,maxResponseBytes=1048576}) {
 if(typeof authenticate!=='function')throw Error('authentication adapter required');
 if(!Number.isSafeInteger(maxRequestBytes)||maxRequestBytes<1||!Number.isSafeInteger(maxResponseBytes)||maxResponseBytes<1)throw Error('positive body limits required');
 return async request=>{
  let host;try{host=new URL('http://'+(request.headers.get('host')??new URL(request.url).host)).hostname;}catch{return new Response('Host denied',{status:403});}if(!allowedHosts.includes(host))return new Response('Host denied',{status:403});
  const origin=request.headers.get('origin');if(origin&&!allowedOrigins.includes(origin))return new Response('Origin denied',{status:403});
  let context;try{context=await authenticate(request);}catch{return new Response('Unauthorized',{status:401});}
  if(!context?.principal?.authenticated||context.channel!=='external')return new Response('Unauthorized',{status:401});
  if(request.method!=='POST')return new Response('Method not allowed',{status:405,headers:{Allow:'POST'}});
  const declared=request.headers.get('content-length');if(declared&&(!/^\d+$/.test(declared)||Number(declared)>maxRequestBytes))return new Response('Request too large',{status:413});
  let parsedBody;try{const body=await boundedBytes(request.body,maxRequestBytes);parsedBody=parseStrict(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch(error){return new Response(error.message==='body-limit'?'Request too large':'Invalid JSON',{status:error.message==='body-limit'?413:400});}
  const server=new McpServer({name:'botsteam-governed-gateway',version:'0.0.1'});
  for(const tool of tools){
   const base={toolId:tool.toolId,version:tool.version,schemaVersion:tool.schemaVersion,slotId:context.slot?.id};
   try{gateway.authorize(context,base);}catch{continue;}
   server.registerTool(tool.name,{description:tool.description,inputSchema:{payload:z.record(z.string(),z.unknown()),effectKey:z.string().optional(),approvalId:z.uuid().optional(),intent:z.record(z.string(),z.unknown()).optional()}},async args=>{
    try{const result=await gateway.execute(context,{...base,payload:args.payload,...(args.effectKey?{effectKey:args.effectKey}:{}),...(args.intent?{intent:args.intent}:{}),...(args.approvalId?{approvalId:args.approvalId}:{})},tool.adapter);return {content:[{type:'text',text:JSON.stringify(result)}]};}
    catch{return {isError:true,content:[{type:'text',text:'Tool denied or execution failed; inspect authorized work record.'}]};}
   });
  }
  const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  try{await server.connect(transport);const response=await transport.handleRequest(request,{parsedBody});let body;try{body=await boundedBytes(response.body,maxResponseBytes);}catch{return new Response('Response too large',{status:502});}return new Response(body,{status:response.status,headers:response.headers});}
  finally{await transport.close();await server.close();}
 };
}
