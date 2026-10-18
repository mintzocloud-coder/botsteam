import test from'node:test';import assert from'node:assert/strict';import{POST}from'../app/api/work/route.js';
test('work rejects cross-origin requests before authorization',async()=>{const r=await POST(new Request('https://web.test/api/work',{method:'POST',headers:{origin:'https://other.test'},body:'{}'}));assert.equal(r.status,403)});
test('work rejects empty and malformed payloads',async()=>{for(const body of['broken','{}']){const r=await POST(new Request('https://web.test/api/work',{method:'POST',body}));assert.ok([400,422].includes(r.status))}});
test('valid objective without stable identifiers fails closed',async()=>{const r=await POST(new Request('https://web.test/api/work',{method:'POST',body:JSON.stringify({objective:'Review stock'})}));assert.equal(r.status,422)});
