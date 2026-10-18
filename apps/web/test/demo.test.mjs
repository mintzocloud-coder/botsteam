import test from 'node:test';import assert from 'node:assert/strict';
import {POST} from '../app/api/demo/route.js';
test('fixture accepts a valid goal but never claims execution',async()=>{const r=await POST(new Request('https://example.test/api/demo',{method:'POST',body:JSON.stringify({message:'Review my catalog'})}));assert.equal(r.status,200);const b=await r.json();assert.equal(b.mode,'fixture');assert.equal(b.status,'draft');assert.match(b.message,/No AI provider or external action ran/)});
test('empty and oversized requests reject',async()=>{for(const message of ['', 'x'.repeat(4001)]){const r=await POST(new Request('https://example.test/api/demo',{method:'POST',body:JSON.stringify({message})}));assert.equal(r.status,422)}});
test('malformed request rejects safely',async()=>{const r=await POST(new Request('https://example.test/api/demo',{method:'POST',body:'broken'}));assert.equal(r.status,400)});
