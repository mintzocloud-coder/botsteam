import {domainProxy} from '../../../../lib/domain-proxy.js';
async function handle(request,context){const {path}=await context.params;return domainProxy(request,path)}
export const GET=handle, POST=handle, PUT=handle, PATCH=handle, DELETE=handle;
