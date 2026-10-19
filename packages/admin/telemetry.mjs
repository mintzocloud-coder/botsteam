import {createPrivilegedTelemetryReader} from '../observability/index.mjs';
/** The HTTP handler supplies freshly loaded grants; no customer-controlled permissions. */
export function createAdminTelemetryLookup({customerDb,clock}){
 const read=createPrivilegedTelemetryReader({db:customerDb,clock,authorizeCurrentPermission:async({principal,permission})=>permission==='ops.telemetry.read'&&principal?.audience==='botsteam-super-admin'&&typeof principal.userId==='string'&&Array.isArray(principal.permissions)&&['operations:read','operations:telemetry:read'].every(p=>principal.permissions.includes('*')||principal.permissions.includes(p))});
 return ({admin,...query})=>read({...query,principal:admin});
}
