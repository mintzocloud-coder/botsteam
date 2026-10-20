import {createHostedMcpRuntime} from '../../packages/admin/hosted-mcp-runtime.mjs';
import {createApplicationRuntime} from './application-runtime.mjs';
/** Host composition only: no listener, deployment or credential acquisition. */
export async function createHostedApplicationRuntime({hostedMcp,...application}){
 if(!hostedMcp||application.mcpHandler||application.mcpPathPrefix)throw Error('Explicit hosted MCP configuration required');
 const endpoint=new URL(hostedMcp.resource),base=new URL(application.baseURL);
 if(endpoint.origin!==base.origin||endpoint.pathname.startsWith('/api/')||endpoint.pathname==='/')throw Error('Dedicated same-origin MCP resource required');
 const mcp=await createHostedMcpRuntime({...hostedMcp,pool:application.db});
 return {...createApplicationRuntime({...application,mcpHandler:mcp.handle,mcpPathPrefix:endpoint.pathname}),hostedMcp:mcp};
}
