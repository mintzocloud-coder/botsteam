/** Read-only diagnostics. Values are computed only from explicit imported observations. */
export function computeCommerceInsights(records,{now=new Date().toISOString()}={}){
 const nowMs=Date.parse(now);if(!Number.isFinite(nowMs))throw Error('Insight clock required');
 const observations=records.flatMap(record=>(record.payload?.rows??[]).map(row=>({row,evidence:{report_id:record.id,report_revision:record.revision,row_id:row.id,source:row.source,observed_at:row.observed_at}})));
 const items=[];
 const emit=(metric,o,value,missing=[],extra={})=>items.push({metric,state:missing.length?'held':'computed',value:missing.length?null:value,missing,measurement:o.row.estimated?'estimated':'measured',dimensions:{account_id:o.row.account_id??null,marketplace:o.row.marketplace??null,sku:o.row.sku??null,currency:o.row.currency??null},evidence:[o.evidence],...extra});
 for(const o of observations){const r=o.row;
 if(r.record_type==='inventory'){
 emit('stockout',o,r.quantity===0,!r.account_id||!r.marketplace||!r.sku?['account_id','marketplace','sku'].filter(k=>!r[k]):[]);
 const received=Date.parse(r.inventory_received_at);emit('inventory_age_days',o,Math.floor((nowMs-received)/86400000),[...(!Number.isFinite(received)?['inventory_received_at']:received>nowMs?['valid_inventory_received_at']:[]),...['account_id','marketplace','sku'].filter(k=>!r[k])]);
 }
 if(r.record_type==='pricing')emit('observed_price_minor',o,r.price_minor,['account_id','marketplace','sku','currency'].filter(k=>!r[k]));
 if(r.record_type==='ads')emit('ad_roas',o,r.attributed_sales_minor/r.spend_minor,[...(!r.account_id?['account_id']:[]),...(!r.marketplace?['marketplace']:[]),...(r.attributed_sales_minor===undefined?['attributed_sales_minor']:[]),...(r.spend_minor<=0?['positive_spend_minor']:[])]);
 if(r.record_type==='settlements'){
 const fields=['revenue_minor','cogs_minor','fees_minor','shipping_minor','refunds_minor','tax_minor'];const missing=[...fields.filter(k=>r[k]===undefined),...['account_id','marketplace','period_start','period_end'].filter(k=>!r[k])];
 const profit=r.revenue_minor-r.cogs_minor-r.fees_minor-r.shipping_minor-r.refunds_minor-r.tax_minor;if(!missing.length&&!Number.isSafeInteger(profit))missing.push('safe_integer_profit');emit('settlement_profit_minor',o,profit,missing);
 }
 if(r.record_type==='returns'){
 const keys=['account_id','marketplace','sku','order_id'];const missing=keys.filter(k=>!r[k]);const matches=observations.filter(x=>x.row.record_type==='orders'&&keys.every(k=>r[k]&&x.row[k]===r[k]));
 const related=observations.filter(x=>x.row.record_type==='returns'&&keys.every(k=>r[k]&&x.row[k]===r[k]));
 if(matches.length!==1)missing.push('unique_matching_order');if(related.length!==1)missing.push('unique_return_observation');const order=matches[0];if(!order?.row.quantity)missing.push('order_quantity');if(order&&r.quantity>order.row.quantity)missing.push('return_quantity_within_order');
 emit('order_return_rate',o,r.quantity/(order?.row.quantity??0),missing,{measurement:r.estimated||order?.row.estimated?'estimated':'measured',evidence:[o.evidence,...(order?[order.evidence]:[])]});
 }
 }
 for(const [kind,metric]of [['pricing','observed_price_minor'],['inventory','stockout'],['inventory','inventory_age_days'],['ads','ad_roas'],['settlements','settlement_profit_minor'],['returns','order_return_rate']])if(!observations.some(o=>o.row.record_type===kind))items.push({metric,state:'held',value:null,missing:[`${kind}_report`],evidence:[],measurement:'unknown',dimensions:{}});
 return {mode:'read-only-diagnostics',computed_at:new Date(nowMs).toISOString(),items};
}
