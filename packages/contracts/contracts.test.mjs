import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandSchema, moneySchema, eventSchema, assertPrincipal, DomainError, responseError } from './index.mjs';
test('commands require revision and idempotency for edits',()=>{
 assert.equal(commandSchema.safeParse({command_id:crypto.randomUUID(),idempotency_key:'x',correlation_id:crypto.randomUUID(),payload:{},expected_revision:0}).success,false);
 assert.equal(commandSchema.safeParse({command_id:crypto.randomUUID(),idempotency_key:'x',correlation_id:crypto.randomUUID(),payload:{}}).success,true);
});
test('money never accepts floats, unsafe numbers or absent currency',()=>{
 for(const x of [{amount_minor:1.1,currency:'INR'},{amount_minor:2**54,currency:'USD'},{amount_minor:1,currency:'usd'}])assert.equal(moneySchema.safeParse(x).success,false);
});
test('tenant is derived from authenticated session with explicit membership',()=>{
 assert.throws(()=>assertPrincipal({organization_id:'forged'}),{code:'UNAUTHENTICATED'});
 const s={user_id:'u',organization_id:'a',memberships:[{organization_id:'a',role:'Viewer',status:'active'}]};
 assert.equal(assertPrincipal(s,'a').user_id,'u');
 assert.throws(()=>assertPrincipal(s,'b'),{code:'FORBIDDEN'});
});
test('event schema rejects incompatible major and secrets in error responses',()=>{
 assert.equal(eventSchema.safeParse({schema_version:2}).success,false);
 const e=responseError(new Error('token sk-secret password'), 'r');
 assert.equal(JSON.stringify(e).includes('sk-secret'),false);
 assert.equal(responseError(new DomainError('FORBIDDEN','Access denied'), 'r').error.code,'FORBIDDEN');
});
