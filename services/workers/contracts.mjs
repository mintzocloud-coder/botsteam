export function validateResume(pending,decision,now){
 if(!Number.isFinite(now)||!Number.isFinite(pending.expiresAt)||!decision.approved||pending.expiresAt<=now||['organizationId','digest','toolVersion','schemaVersion','connectorVersion','policyVersion'].some(k=>pending[k]!==decision[k])||!pending.organizationId||!pending.digest||!pending.toolVersion)throw new Error('approval invalid; reapproval required');return true;
}
export function nextEffectState(state,event){
 if(state==='unknown-effect'){
 if(event.type!=='reconcile')throw new Error('reconcile-first');
 if(event.observation==='matches')return 'verifying';
 if(event.observation==='absent'&&event.approvalValid)return 'authorized';
 if(event.observation==='ambiguous')return state;
 throw new Error('absence and valid approval required');}
 if(state==='dispatching'&&event.type==='timeout')return 'unknown-effect';
 if(state==='dispatching'&&event.type==='receipt')return 'verifying';
 throw new Error('unsupported effect transition');
}
const transitions={created:['queued','cancel-requested'],queued:['running','cancel-requested'],running:['waiting-data','waiting-approval','waiting-provider','verifying','unknown-effect','failed','cancel-requested'], 'waiting-data':['running','failed','cancel-requested'],'waiting-approval':['running','failed','cancel-requested'],'waiting-provider':['running','verifying','unknown-effect','failed','cancel-requested'],verifying:['completed-verified','waiting-provider','unknown-effect','failed'], 'unknown-effect':['recovering','verifying'],recovering:['running','verifying','unknown-effect','failed'],'cancel-requested':['cancelled','unknown-effect'],failed:[],cancelled:[],'completed-verified':[]};
export function projectTask(previous,event){
 if(!transitions[previous.state]?.includes(event.state))throw new Error('invalid task transition');
 if(event.revision!==previous.revision+1)throw new Error('projection revision conflict');
 if(event.state==='completed-verified'&&(previous.state!=='verifying'||!Array.isArray(event.evidenceRefs)||!event.evidenceRefs.length||event.evidenceRefs.some(e=>typeof e!=='string'||!e.trim())))throw new Error('independent verification evidence required');return structuredClone({...previous,...event});
}
