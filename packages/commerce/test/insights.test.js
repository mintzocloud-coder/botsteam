import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createCommerceHandler,workspaceMigration} from '../src/workspace.js';
import {normalizeCommerceReport} from '../src/report-normalizers.js';
test('tenant read-only diagnostics compute literal observations and hold missing inputs',async()=>{
 const db=new PGlite();try{await db.exec('CREATE SCHEMA commerce');await db.exec(workspaceMigration);let tenant='a';const h=createCommerceHandler({db,resolvePrincipal:async()=>({tenant_id:tenant,actor_id:'u',scopes:['commerce:read','commerce:write']})});
 const common={observed_at:'2026-01-02T00:00:00Z',account_id:'seller',marketplace:'US',sku:'shirt'};
 const reports={inventory:[{...common,id:'i',quantity:'0',inventory_received_at:'2026-01-01T00:00:00Z'}],ads:[{...common,id:'a',currency:'USD',spend_minor:'100',attributed_sales_minor:'250',impressions:'20',clicks:'2'}],settlements:[{...common,id:'s',currency:'USD',amount_minor:'1000',receipt_type:'sale',revenue_minor:'1000',cogs_minor:'100',fees_minor:'50',shipping_minor:'20',refunds_minor:'10',tax_minor:'20',period_start:'2026-01-01T00:00:00Z',period_end:'2026-01-02T00:00:00Z'}],orders:[{...common,id:'o',order_id:'order',currency:'USD',amount_minor:'1000',status:'delivered',quantity:'4'}],returns:[{...common,id:'r',order_id:'order',quantity:'1',reason_code:'size_fit'}]};
 for(const[kind,raw]of Object.entries(reports)){const rows=normalizeCommerceReport(kind,raw,{source:'fixture',estimated:kind==='ads'});await db.query("INSERT INTO commerce.workspace_record(tenant_id,kind,id,state,payload) VALUES($1,$2,$3,'imported',$4)",['a',kind,kind,JSON.stringify({rows})]);}
 const get=async()=>{const response=await h(new Request('https://test/api/v1/catalog/insights'));assert.equal(response.status,200);return response.json();};const result=await get();const metric=k=>result.items.find(i=>i.metric===k);
 assert.equal(metric('stockout').value,true);assert.equal(metric('ad_roas').value,2.5);assert.equal(metric('ad_roas').measurement,'estimated');assert.equal(metric('settlement_profit_minor').value,800);assert.equal(metric('order_return_rate').value,0.25);assert.equal(metric('order_return_rate').evidence.length,2);assert.equal(metric('ad_roas').dimensions.currency,'USD');
 tenant='b';assert.ok((await get()).items.every(i=>i.state==='held'));assert.equal((await db.query('SELECT count(*) FROM commerce.workspace_history')).rows[0].count,0);
 tenant='a';await db.query("UPDATE commerce.workspace_record SET payload=jsonb_set(payload,'{rows,0,spend_minor}','0') WHERE kind='ads'");assert.equal((await get()).items.find(i=>i.metric==='ad_roas').state,'held');
 }finally{await db.close();}
});
