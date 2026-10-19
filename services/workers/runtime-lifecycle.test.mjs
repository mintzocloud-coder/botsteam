import test from 'node:test';import assert from 'node:assert/strict';import {runWorkerRuntime} from './runtime.mjs';
test('relay failure stops worker, aborts relay lifecycle and closes its connection',async()=>{
 let state='RUNNING',finish,closed=false,shutdown=0;const running=new Promise(resolve=>{finish=resolve;});const failure=Error('relay unavailable');
 const service={relayHost:{run:async()=>{throw failure;}},start:async()=>({run:()=>running,worker:{getState:()=>state,shutdown:()=>{state='STOPPED';shutdown++;finish();}},connection:{close:async()=>{closed=true;}}})};
 await assert.rejects(runWorkerRuntime(service),e=>e===failure);assert.equal(shutdown,1);assert.equal(closed,true);
});
test('worker failure aborts and settles relay before connection close',async()=>{
 const failure=Error('worker unavailable');let aborted=false,closed=false;
 const service={relayHost:{run:({signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve();},{once:true}))},start:async()=>({run:async()=>{throw failure;},worker:{getState:()=>'FAILED'},connection:{close:async()=>{assert.equal(aborted,true);closed=true;}}})};
 await assert.rejects(runWorkerRuntime(service),e=>e===failure);assert.equal(closed,true);
});
