import{backendRequest}from'../../../../lib/backend.js';
export async function GET(request,{params}){const{id}=await params;if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:'Invalid task reference.'},{status:422});return backendRequest(request,'/api/v1/tasks/'+id)}
