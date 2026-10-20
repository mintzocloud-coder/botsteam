import {catalogData} from './catalog-workspace.js';
export function approvedPublication(publication,approval,now=Date.now()){
 const p=publication?.payload,s=approval?.snapshot;
 if(!publication?.id||p?.central_intent_id!==publication.id||approval?.id!==publication.id||approval.digest!==p.central_digest||s?.intent_id!==publication.id||s.operation!=='marketplace.publish'||s.payload?.draft_id!==p.draft_id||s.payload?.draft_revision!==p.draft_revision)throw Error('The central approval does not match this exact publication proposal.');
 if(approval.decision!=='approved'||!approval.approval_id)throw Error('Approve this exact proposal in Approvals before queueing it.');
 if(!Number.isFinite(Date.parse(s.expiry))||Date.parse(s.expiry)<=now)throw Error('This approval expired. Create and review a current proposal.');
 if(Number(approval.consumed)!==0)throw Error('This approval was already used. Check publication status.');
 return approval;
}
export async function checkPublicationApproval(request,publication){const approval=catalogData(await request('approvals/'+encodeURIComponent(publication.id)));return approvedPublication(publication,approval);}
export async function enqueuePublication(request,publication){await checkPublicationApproval(request,publication);return catalogData(await request('publishing/queue','POST',{intent_id:publication.id}));}
