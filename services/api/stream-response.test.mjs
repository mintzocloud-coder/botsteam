import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {sendFetchResponse} from './domain-runtime.mjs';
test('HTTP response streams before completion and cancels source on disconnect',async()=>{
 let source,closed;const cancelled=new Promise(resolve=>closed=resolve);
 const server=createServer((req,res)=>{const stream=new ReadableStream({start(c){source=c;c.enqueue(new TextEncoder().encode('data: first\n\n'));},cancel(){closed();}});sendFetchResponse(new Response(stream,{headers:{'content-type':'text/event-stream'}}),res);});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{const response=await fetch('http://127.0.0.1:'+server.address().port);const reader=response.body.getReader();const first=await reader.read();assert.equal(new TextDecoder().decode(first.value),'data: first\n\n');await reader.cancel();await cancelled;}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
