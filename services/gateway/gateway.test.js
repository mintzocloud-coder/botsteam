import test from 'node:test';
import assert from 'node:assert/strict';
import { ToolRegistry, Gateway } from './index.js';
const setup = (risk='read') => {
 const registry=new ToolRegistry(); registry.publish({id:'catalog',version:'1',risk,provider:'fixture',schemaVersion:'1',inputSchema:{type:'object',properties:{sku:{type:'string'}},required:['sku'],additionalProperties:false},connectorVersion:'fixture-1',operation:'write',published:true});
 const gateway=new Gateway({registry,clock:()=>1000});
 const context={principal:{id:'u',organizationId:'o',authenticated:true},grant:{id:'g',organizationId:'o',principalId:'u',slots:['s'],tools:['catalog@1'],expiresAt:2000,epoch:0,scopes:[risk]},slot:{id:'s',organizationId:'o',assigned:true,verified:true,provider:'fixture'},productRights:['hosted-mcp'],channel:'external',policyVersion:'1'};
 const request={toolId:'catalog',version:'1',schemaVersion:'1',slotId:'s',effectKey:'e',payload:{sku:'A'}};request.intent={digest_profile:'BT-APPROVAL-JCS-1',intent_schema_version:1,intent_id:'e',manifest_id:'m',tool_id:'catalog',tool_version:'1',tool_input_schema_hash:'1',connector_version:'fixture-1',tenant:'o',target:{slotId:'s'},sources:[],payload:{sku:'A'},bounds:{maxOperations:1},expiry:new Date(1900).toISOString(),expected_provider_state:{status:'absent'},manifest:[{id:'item-1'}],policy_version:'1',operation:'write'};return {gateway,registry,context,request};
};
test('tenant, slot, version, product and grant checks deny before adapter invocation',async()=>{
 for(const mutate of [c=>c.principal.organizationId='x',c=>c.grant.slots=[],c=>c.grant.tools=['catalog@2'],c=>c.productRights=[],c=>c.grant.expiresAt=999,c=>c.slot.verified=false]){
 const {gateway,context,request}=setup();mutate(context);let calls=0;await assert.rejects(()=>gateway.execute(context,request,async()=>{calls++}));assert.equal(calls,0);
 }
});
test('read executes and revoked grants fail',async()=>{const {gateway,context,request}=setup();assert.equal((await gateway.execute(context,request,async()=>({ok:true}))).result.ok,true);gateway.revokeGrant('g');await assert.rejects(()=>gateway.execute(context,request,async()=>{}),/revoked/)});
test('finance always denied; protected writes require exact approval',async()=>{let s=setup('finance-write');await assert.rejects(()=>s.gateway.execute(s.context,s.request,async()=>{}),/financial/);s=setup('write');await assert.rejects(()=>s.gateway.execute(s.context,s.request,async()=>{}),/approval/);});
test('unknown effect cannot replay; absence reconciliation permits same intent retry',async()=>{
 const {gateway,context,request}=setup('write');gateway.approve(context,request,{expiresAt:1900,nonce:'n'});
 await assert.rejects(()=>gateway.execute(context,request,async()=>{throw Error('timeout')}),/timeout/);
 assert.equal(gateway.journal.get('o:e').state,'unknown-effect');await assert.rejects(()=>gateway.execute(context,request,async()=>{}),/reconcile/);
 gateway.reconcile('o','e',{status:'absent',evidenceRef:'fixture:readback'});
 assert.equal((await gateway.execute(context,request,async()=>({receipt:'fixture:1'}))).state,'effect-recorded');
 await assert.rejects(()=>gateway.execute(context,request,async()=>{}),/already/);
});
test('payload mutation invalidates approval and pre-dispatch revocation denies',async()=>{const {gateway,context,request}=setup('write');gateway.approve(context,request,{expiresAt:1900,nonce:'n'});await assert.rejects(()=>gateway.execute(context,{...request,payload:{sku:'B'}},async()=>{}),/approval/);gateway.registry.revoke('catalog','1');await assert.rejects(()=>gateway.execute(context,request,async()=>{}),/published/);});
test('restart imports dispatch markers as unknown and requires reconciliation',async()=>{const {gateway,context,request}=setup('write');gateway.approve(context,request,{expiresAt:1900,nonce:'n'});let release;const pending=gateway.execute(context,request,()=>new Promise(r=>release=r));const restored=new Gateway({registry:gateway.registry,clock:()=>1000,snapshot:gateway.snapshot()});assert.equal(restored.journal.get('o:e').state,'unknown-effect');await assert.rejects(()=>restored.execute(context,request,async()=>{}),/reconcile/);release({receipt:'fixture'});await pending;});

test('nonfinite approval expiry, nonce reuse and tool-version replacement denied',()=>{const {gateway,context,request,registry}=setup('write');for(const expiresAt of [NaN,Infinity])assert.throws(()=>gateway.approve(context,request,{expiresAt,nonce:'n'}));gateway.approve(context,request,{expiresAt:1900,nonce:'n'});assert.throws(()=>gateway.approve(context,request,{expiresAt:1900,nonce:'n'}));assert.throws(()=>registry.publish({id:'catalog',version:'1',schemaVersion:'1',inputSchema:{type:'object'},risk:'read',provider:'fixture'}),/immutable/);});

test('current policy or operation change invalidates dispatch',async()=>{for(const change of [s=>s.context.policyVersion='2',s=>s.request.intent.operation='delete']){const s=setup('write');s.gateway.approve(s.context,s.request,{expiresAt:1900,nonce:'n'});change(s);await assert.rejects(()=>s.gateway.execute(s.context,s.request,async()=>{}),/policy version mismatch/);}});

test('read payload schema blocks additional fields, wrong type and non-JSON objects',async()=>{for(const payload of [{sku:3},{sku:'A',tenantOverride:'x'},new Date()]){const s=setup();let calls=0;await assert.rejects(()=>s.gateway.execute(s.context,{...s.request,payload},async()=>calls++));assert.equal(calls,0);}});
