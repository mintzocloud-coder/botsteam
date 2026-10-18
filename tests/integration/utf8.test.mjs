import {test} from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {createApi} from '../../services/api/index.mjs';
test('UTF-8 Gujarati survives a split TCP character',async()=>{
 const s=createApi({sessionResolver:async()=>({user_id:'u',organization_id:'a',memberships:[{organization_id:'a',role:'Operator',status:'active',product_rights:['ai-staff']}]})});await new Promise(r=>s.listen(0,'127.0.0.1',r));
 try{const objective='મારા વ્યવસાયનું વિશ્લેષણ કરો';const body=Buffer.from(JSON.stringify({command_id:crypto.randomUUID(),idempotency_key:'utf8',correlation_id:crypto.randomUUID(),payload:{objective}}));const split=body.indexOf(Buffer.from('મા'))+1;
 const result=await new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:s.address().port,path:'/api/v1/tasks',method:'POST',headers:{'content-type':'application/json'}},res=>{let out='';res.on('data',c=>out+=c);res.on('end',()=>resolve(JSON.parse(out)));});req.on('error',reject);req.write(body.subarray(0,split));setImmediate(()=>req.end(body.subarray(split)));});assert.equal(result.data.objective,objective);
 }finally{await new Promise(r=>s.close(r));}
});
