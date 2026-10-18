import Ajv from 'ajv';
import { freezeIntent, canonicalize } from '../../packages/policy/index.mjs';
export function intentDigest(context,request){
 const frozen=freezeIntent(request.intent);const i=frozen.snapshot;
 if(i.tenant!==context.principal.organizationId||i.target.slotId!==request.slotId||i.tool_id!==request.toolId||i.tool_version!==request.version||i.tool_input_schema_hash!==request.schemaVersion||canonicalize(i.payload)!==canonicalize(request.payload)||i.intent_id!==request.effectKey)throw Error('approval intent mismatch');
 return frozen.digest;
}
export class ToolRegistry {
 #tools=new Map(); #validators=new Map(); #ajv=new Ajv({strict:true,allErrors:false,coerceTypes:false,useDefaults:false,removeAdditional:false});
 publish(tool){if(!tool.inputSchema||tool.inputSchema.type!=='object')throw Error('explicit object input schema required');const validate=this.#ajv.compile(tool.inputSchema);if(tool.risk==='write'&&(!tool.connectorVersion||!tool.operation))throw Error('write contract requires connector version and operation');if(!tool.id||!tool.version||!tool.schemaVersion||!['read','write','finance-write'].includes(tool.risk)||!tool.provider)throw Error('invalid tool');if(this.#tools.has(`${tool.id}@${tool.version}`))throw Error('immutable tool version');this.#validators.set(`${tool.id}@${tool.version}`,validate);this.#tools.set(`${tool.id}@${tool.version}`,structuredClone({...tool,published:true}));}
 validate(id,version,payload){canonicalize(payload);const validator=this.#validators.get(`${id}@${version}`);if(!validator||!validator(payload))throw Error('tool input schema denied');}
 revoke(id,version){const tool=this.#tools.get(`${id}@${version}`);if(tool)tool.published=false;}
 get(id,version){const tool=this.#tools.get(`${id}@${version}`);return tool?structuredClone(tool):undefined;}
}
export class Gateway {
 constructor({registry,clock=Date.now,journal=new Map(),snapshot,durableJournal}){this.registry=registry;this.clock=clock;this.durableJournal=durableJournal;this.journal=journal;this.revocations=new Map();this.approvals=new Map();this.killSwitch=false;this.nonces=new Set();if(snapshot){if(snapshot.version!==1)throw Error('unsupported journal snapshot');this.journal=new Map(structuredClone(snapshot.journal));for(const entry of this.journal.values())if(entry.state==='dispatching')entry.state='unknown-effect';this.revocations=new Map(snapshot.revocations);this.approvals=new Map(structuredClone(snapshot.approvals));this.killSwitch=snapshot.killSwitch;this.nonces=new Set(snapshot.nonces??[]);}}
 snapshot(){return structuredClone({version:1,journal:[...this.journal],revocations:[...this.revocations],approvals:[...this.approvals],killSwitch:this.killSwitch,nonces:[...this.nonces]});}
 revokeGrant(id){this.revocations.set(id,(this.revocations.get(id)??0)+1);}
 authorize(c,r){
 const {principal:p,grant:g,slot:s}=c;const t=this.registry.get(r.toolId,r.version);
 if(!p?.authenticated||!p.id||!p.organizationId)throw Error('unauthenticated');
 if(!g||g.organizationId!==p.organizationId||g.principalId!==p.id||s?.organizationId!==p.organizationId)throw Error('tenant/principal mismatch');
 if(g.epoch!==(this.revocations.get(g.id)??0))throw Error('grant revoked');
 if(!Number.isFinite(g.expiresAt)||g.expiresAt<=this.clock())throw Error('grant expired');
 if(!s.assigned||!s.verified||s.id!==r.slotId||!g.slots.includes(s.id))throw Error('slot denied');
 if(!t?.published||t.schemaVersion!==r.schemaVersion||s.provider!==t.provider||!g.tools.includes(`${r.toolId}@${r.version}`))throw Error('tool version not published or granted');
 if(!['external','internal'].includes(c.channel)||!c.productRights.includes(c.channel==='external'?'hosted-mcp':'ai-staff'))throw Error('product denied');
 if(!g.scopes.includes(t.risk))throw Error('scope denied');
 if(t.risk==='write'&&r.intent&&(r.intent.connector_version!==t.connectorVersion||r.intent.policy_version!==c.policyVersion||r.intent.operation!==t.operation))throw Error('approval connector/policy version mismatch');
 if(t.risk==='finance-write')throw Error('financial writes disabled');
 if(this.killSwitch)throw Error('kill switch active');
 return t;
 }
 // Called only by trusted approval service after authenticated approver/ACL checks.
 approve(c,r,{expiresAt,nonce}){this.authorize(c,r);if(!nonce||this.nonces.has(nonce)||!Number.isFinite(expiresAt)||expiresAt<=this.clock()||expiresAt>Date.parse(r.intent?.expiry))throw Error('invalid approval');const digest=intentDigest(c,r);this.nonces.add(nonce);this.approvals.set(digest,{expiresAt,nonce,consumed:false});return digest;}
 async execute(c,r,adapter){
 const tool=this.authorize(c,r);this.registry.validate(r.toolId,r.version,r.payload);if(tool.risk==='read')return {state:'observed',result:await adapter(structuredClone(r.payload)),evidenceLevel:'adapter-result'};
 const digest=intentDigest(c,r);if(this.durableJournal)return this.durableJournal.execute({organizationId:c.principal.organizationId,actorId:c.principal.id,logicalEffectKey:r.effectKey,intent:r.intent,approvalId:r.approvalId},adapter);const approval=this.approvals.get(digest);
 if(!approval||approval.expiresAt<=this.clock())throw Error('exact approval required');
 if(!r.effectKey)throw Error('effect key required');
 const key=`${c.principal.organizationId}:${r.effectKey}`, prior=this.journal.get(key);
 if(prior&&prior.digest!==digest)throw Error('effect key bound to another intent');
 if(prior&&['dispatching','unknown-effect'].includes(prior.state))throw Error('reconcile before retry');
 if(['effect-recorded','observed'].includes(prior?.state)||approval.consumed)throw Error('already consumed');
 this.authorize(c,r); // Recheck immediately before effect. No await between check and dispatch marker.
 this.journal.set(key,{digest,state:'dispatching',request:structuredClone(r),at:this.clock()});
 try{const result=await adapter(structuredClone(r.payload));approval.consumed=true;this.journal.set(key,{digest,state:'effect-recorded',result:structuredClone(result),at:this.clock()});return {state:'effect-recorded',result};}
 catch(error){this.journal.set(key,{digest,state:'unknown-effect',at:this.clock()});throw error;}
 }
 reconcile(org,key,{status,evidenceRef}){const id=`${org}:${key}`,entry=this.journal.get(id);if(!entry||!['unknown-effect','dispatching'].includes(entry.state)||!evidenceRef||!['absent','observed','ambiguous'].includes(status))throw Error('invalid reconciliation');entry.state=status==='absent'?'absence-proved':status==='observed'?'observed':'unknown-effect';entry.evidenceRef=evidenceRef;return structuredClone(entry);}
}
export { PostgresExecutionJournal } from './postgres-journal.js';
