import {backendRequest} from '../../../../../lib/backend.js';
export async function GET(request,{params}){const{id}=await params;if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return Response.json({error:'Invalid task reference.'},{status:422});return backendRequest(request,'/api/v1/work-center/'+id+'/history');}
