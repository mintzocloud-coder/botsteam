import {authProxy} from '../../../../lib/auth-proxy.js';
async function handle(request,{params}){const {all}=await params;return authProxy(request,all.join('/'),{admin:true})}
export const GET=handle,POST=handle;
