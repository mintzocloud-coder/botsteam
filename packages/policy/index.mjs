import { createHash, randomUUID } from 'node:crypto';
function validString(s) { if (!s.isWellFormed()) throw Error('Invalid Unicode'); return JSON.stringify(s); }
export function canonicalize(value) {
 const seen=new Set();
 function visit(v) {
  if(v===null)return 'null';
  if(typeof v==='string')return validString(v);
  if(typeof v==='boolean')return String(v);
  if(typeof v==='number'){if(!Number.isFinite(v)||(Number.isInteger(v)&&!Number.isSafeInteger(v)))throw Error('Unsafe number');return JSON.stringify(v);}
  if(typeof v!=='object'||seen.has(v))throw Error('Non-JSON or cyclic value');
  seen.add(v);let result;
  if(Array.isArray(v)){if(Object.keys(v).length!==v.length)throw Error('Sparse/extended array');result='['+v.map(visit).join(',')+']';}
  else {if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('Non-JSON object');result='{'+Object.keys(v).sort().map(k=>validString(k)+':'+visit(v[k])).join(',')+'}';}
  seen.delete(v);return result;
 } return visit(value);
}
// Walk the lexical structure before JSON.parse so duplicate keys cannot disappear.
export function parseStrict(text) {
 let i=0;const ws=()=>{while(/\s/.test(text[i]??'')&&i<text.length)i++;};
 const str=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue;}if(text[i++]==='"')return JSON.parse(text.slice(start,i));}throw Error('Unterminated string');};
 function value(){ws();if(text[i]==='{'){i++;ws();const keys=new Set();if(text[i]==='}'){i++;return;}while(true){ws();if(text[i]!=='"')throw Error('Expected key');const k=str();if(keys.has(k))throw Error('Duplicate key');keys.add(k);ws();if(text[i++]!==':')throw Error('Expected colon');value();ws();const c=text[i++];if(c==='}')return;if(c!==',')throw Error('Expected comma');}}else if(text[i]==='['){i++;ws();if(text[i]===']'){i++;return;}while(true){value();ws();const c=text[i++];if(c===']')return;if(c!==',')throw Error('Expected comma');}}else if(text[i]==='"')str();else{const m=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));if(!m)throw Error('Invalid value');i+=m[0].length;}}
 value();ws();if(i!==text.length)throw Error('Trailing content');const result=JSON.parse(text);canonicalize(result);return result;
}
const required=['operation','policy_version','digest_profile','intent_schema_version','intent_id','manifest_id','tool_id','tool_version','tool_input_schema_hash','connector_version','tenant','target','sources','payload','bounds','expiry','expected_provider_state','manifest'];
const deepFreeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(deepFreeze);Object.freeze(o);}return o;};
export function freezeIntent(input){
 if(required.some(k=>!Object.hasOwn(input,k))||Object.hasOwn(input,'digest')||input.digest_profile!=='BT-APPROVAL-JCS-1')throw Error('Invalid intent contract');
 if(['operation','policy_version','intent_id','manifest_id','tool_id','tool_version','tool_input_schema_hash','connector_version','tenant'].some(k=>typeof input[k]!=='string'||!input[k])||!Array.isArray(input.sources)||!input.payload||typeof input.payload!=='object'||Array.isArray(input.payload)||!input.bounds||typeof input.bounds!=='object'||Array.isArray(input.bounds))throw Error('Invalid intent types');
 if(!Number.isSafeInteger(input.intent_schema_version)||input.intent_schema_version<1||!input.target||typeof input.target!=='object'||Array.isArray(input.target)||typeof input.target.slotId!=='string'||!input.target.slotId)throw Error('Invalid intent schema or target');
 if(typeof input.expiry!=='string'||!Number.isFinite(Date.parse(input.expiry)))throw Error('Invalid expiry');
 const snapshot=parseStrict(canonicalize(input));if(!Array.isArray(snapshot.manifest)||snapshot.manifest.some(x=>typeof x.id!=='string'||!x.id))throw Error('Invalid manifest');
 if(new Set(snapshot.manifest.map(x=>x.id)).size!==snapshot.manifest.length)throw Error('Duplicate manifest item');snapshot.manifest.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const bytes=canonicalize(snapshot);return deepFreeze({snapshot,bytes,digest:createHash('sha256').update(bytes,'utf8').digest('hex')});
}
export class ApprovalStore {
 #records=new Map(); #nonces=new Set();
 approve(frozen,principal,nonce,now=Date.now()){
  const actual=freezeIntent(frozen.snapshot);if(actual.digest!==frozen.digest||principal.tenant!==actual.snapshot.tenant||principal.canApprove!==true||!principal.userId||!nonce||this.#nonces.has(nonce)||Date.parse(actual.snapshot.expiry)<=now)throw Error('Approval denied');
  const id=randomUUID();this.#nonces.add(nonce);this.#records.set(id,{...actual,approver:principal.userId,used:false});return id;
 }
 consume(id,c){const r=this.#records.get(id);if(!r||r.used||c.tenant!==r.snapshot.tenant||c.digest!==r.digest||c.operation!==r.snapshot.operation||c.policyVersion!==r.snapshot.policy_version||c.toolVersion!==r.snapshot.tool_version||c.connectorVersion!==r.snapshot.connector_version||c.schemaHash!==r.snapshot.tool_input_schema_hash||c.toolPublished!==true||!Number.isFinite(c.now)||Date.parse(r.snapshot.expiry)<=c.now)throw Error('Approval invalid or held');r.used=true;return r.snapshot;}
}
export function decide(c){
 const guards=['authenticated','acl','productRight','slotAssigned','toolPublished','providerPermission','clientGrant','sourceFresh','withinLimits','policyActive'];
 if(!c.tenant||c.tenant!==c.resourceTenant||guards.some(k=>c[k]!==true)||c.killSwitch!==false||(c.pii!==false&&c.piiRight!==true))return 'deny';
 if(!['read','draft','marketplace-write','business-write','finance-write'].includes(c.risk)||c.risk==='finance-write')return 'deny';
 if(c.operation==='read'&&c.risk==='read'||c.operation==='draft'&&c.risk==='draft')return 'allow-read/draft';
 if(c.operation!=='write'||!['marketplace-write','business-write'].includes(c.risk))return 'deny';return c.boundedPolicyValid===true?'allow-bounded':'require-approval';
}
export function slotCapacity(products,addons){const seen=new Map();for(const a of addons){if(a.active!==true)continue;if(!a.id||!Number.isSafeInteger(a.count)||a.count<0)throw Error('Invalid addon');if(seen.has(a.id)&&seen.get(a.id)!==a.count)throw Error('Conflicting addon');seen.set(a.id,a.count);}const bases=products.filter(p=>p.active===true).map(p=>{if(!Number.isSafeInteger(p.base)||p.base<0)throw Error('Invalid base');return p.base;});const result=Math.max(0,...bases)+[...seen.values()].reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(result))throw Error('Overflow');return result;}
export class UsageLedger {
 #limit; #spent=0n; #entries=new Map();
 constructor(limit){if(typeof limit!=='bigint'||limit<0n)throw Error('Invalid limit');this.#limit=limit;}
 get available(){return this.#limit-this.#spent-[...this.#entries.values()].filter(x=>x.state==='reserved').reduce((a,b)=>a+b.amount,0n);}
 reserve(id,amount){if(!id||this.#entries.has(id)||typeof amount!=='bigint'||amount<0n||amount>this.available)throw Error('Reservation denied');this.#entries.set(id,{amount,state:'reserved'});}
 settle(id,actual){const r=this.#entries.get(id);if(!r||r.state!=='reserved'||typeof actual!=='bigint'||actual<0n||actual>r.amount)throw Error('Settlement denied');r.state='settled';this.#spent+=actual;}
 release(id){const r=this.#entries.get(id);if(!r||r.state!=='reserved')throw Error('Release denied');r.state='released';}
}
