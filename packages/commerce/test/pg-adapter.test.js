import test from 'node:test';
import assert from 'node:assert/strict';
import {pgPoolAdapter} from '../src/pg-adapter.js';
test('pg pool adapter pins connection and releases on commit/failure without interleaving',async()=>{
 const logs=[];let next=0;
 const pool={query:async()=>{throw new Error('Pool query forbidden inside transaction');},connect:async()=>{const id=next++;return{query:async sql=>logs.push([id,sql]),release:()=>logs.push([id,'release'])};}};
 const adapter=pgPoolAdapter(pool);
 await Promise.all([adapter.transaction(tx=>tx.query('first')),adapter.transaction(tx=>tx.query('second'))]);
 for(const id of [0,1])assert.deepEqual(logs.filter(x=>x[0]===id).map(x=>x[1]),['BEGIN',id===0?'first':'second','COMMIT','release']);
 await assert.rejects(()=>adapter.transaction(async tx=>{await tx.query('fail');throw new Error('boom');}),/boom/);
 assert.deepEqual(logs.filter(x=>x[0]===2).map(x=>x[1]),['BEGIN','fail','ROLLBACK','release']);
});
test('failed rollback discards broken pg connection while preserving original error',async()=>{
 let released;const pool={query:async()=>{},connect:async()=>({query:async sql=>{if(sql==='ROLLBACK')throw new Error('rollback transport failure');},release:error=>{released=error;}})};
 await assert.rejects(()=>pgPoolAdapter(pool).transaction(async()=>{throw new Error('original operation failed');}),/original operation failed/);
 assert.match(released.message,/rollback transport/);
});
