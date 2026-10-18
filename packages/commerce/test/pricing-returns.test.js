import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCommerceReport} from '../src/report-normalizers.js';
import {PGlite} from '@electric-sql/pglite';
import {createCommerceHandler,workspaceMigration} from '../src/workspace.js';
test('pricing and returns are typed observations with immutable report routes',async()=>{
 const price={id:'p',sku:'shirt',observed_at:'2026-01-01T00:00:00Z',currency:'USD',price_minor:'1200'};
 assert.equal(normalizeCommerceReport('pricing',[price],{source:'fixture'})[0].price_minor,1200);
 assert.throws(()=>normalizeCommerceReport('pricing',[{...price,price_minor:'12.00'}],{source:'fixture'}));
 const returned={id:'r',sku:'shirt',observed_at:price.observed_at,quantity:'1',reason_code:'size_fit'};
 assert.equal(normalizeCommerceReport('returns',[returned],{source:'fixture'})[0].reason_code,'size_fit');
 assert.throws(()=>normalizeCommerceReport('returns',[{...returned,reason_code:'made_up'}],{source:'fixture'}));
 const db=new PGlite();try{await db.exec('CREATE SCHEMA commerce');await db.exec(workspaceMigration);const handler=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:'a',actor_id:'u',scopes:['commerce:read','commerce:write']})});
 for(const [kind,row]of [['pricing',price],['returns',returned]]){const csv=Object.keys(row).join(',')+'\n'+Object.values(row).join(',');const r=await handler(new Request('https://test/api/v1/'+kind,{method:'POST',body:JSON.stringify({format:'csv',source:'fixture',csv})}));assert.equal(r.status,201);const data=await r.json();assert.equal(data.payload.rows[0].record_type,kind);assert.equal(data.payload.mode,'read-only-report');const patch=await handler(new Request('https://test/api/v1/'+kind,{method:'PATCH',body:JSON.stringify({id:data.id})}));assert.equal(patch.status,405);}
 assert.equal((await db.query('SELECT count(*) FROM commerce.workspace_history')).rows[0].count,2);
 }finally{await db.close();}
});
