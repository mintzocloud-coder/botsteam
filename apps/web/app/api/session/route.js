import{backendRequest}from'../../../lib/backend.js';
export async function GET(request){return backendRequest(request,'/api/v1/session')}
