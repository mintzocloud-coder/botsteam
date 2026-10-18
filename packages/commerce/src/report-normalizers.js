/** Imported reports are observations, never executable financial instructions. */
const currencies=new Set(Intl.supportedValuesOf('currency'));
const schemas={orders:['id','observed_at','currency','amount_minor','status'],inventory:['id','observed_at','quantity'],ads:['id','observed_at','currency','spend_minor','impressions','clicks'],pricing:['id','observed_at','currency','sku','price_minor'],returns:['id','observed_at','sku','quantity','reason_code'],settlements:['id','observed_at','currency','amount_minor','receipt_type']};
function integer(value,name,{signed=false}={}){if(!new RegExp(signed?'^-?\\d+$':'^\\d+$').test(String(value)))throw Error(`Invalid ${name}`);const n=Number(value);if(!Number.isSafeInteger(n))throw Error(`Invalid ${name}`);return n;}
export function normalizeCommerceReport(kind,rows,{source,estimated=false,receivedAt=new Date().toISOString()}={}){
 if(!schemas[kind]||!source||typeof source!=='string'||!Array.isArray(rows)||rows.length>10000||typeof estimated!=='boolean')throw Error('Report source contract required');
 const receiptTime=Date.parse(receivedAt);if(!Number.isFinite(receiptTime))throw Error('Report receipt time required');
 const ids=new Set();return rows.map(row=>{if(!row||schemas[kind].some(k=>row[k]===undefined||row[k]==='')||ids.has(row.id))throw Error('Required report fields or unique identity missing');ids.add(row.id);
 if(typeof row.id!=='string'||row.id.length>200)throw Error('Invalid report identity');
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(row.observed_at)||!Number.isFinite(Date.parse(row.observed_at))||Date.parse(row.observed_at)>receiptTime)throw Error('Invalid observation timestamp');
 const [year,month,day]=row.observed_at.slice(0,10).split('-').map(Number);if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())throw Error('Invalid calendar date');
 const normalized={id:row.id,observed_at:new Date(row.observed_at).toISOString(),source,estimated,received_at:new Date(receiptTime).toISOString(),record_type:kind};
 if(!['inventory','returns'].includes(kind)){if(!currencies.has(row.currency))throw Error('ISO currency required');normalized.currency=row.currency;}
 for(const field of ['account_id','marketplace','sku','order_id'])if(row[field]!==undefined&&row[field]!==''){if(typeof row[field]!=='string'||!row[field].trim()||row[field].length>200)throw Error(`Invalid ${field}`);normalized[field]=row[field];}
 for(const field of ({orders:['quantity'],ads:['attributed_sales_minor'],settlements:['revenue_minor','cogs_minor','fees_minor','shipping_minor','refunds_minor','tax_minor']}[kind]??[]))if(row[field]!==undefined&&row[field]!=='')normalized[field]=integer(row[field],field);
 for(const field of (kind==='inventory'?['inventory_received_at']:kind==='settlements'?['period_start','period_end']:[]))if(row[field]!==undefined&&row[field]!==''){if(!/^\d{4}-\d{2}-\d{2}T/.test(row[field])||!Number.isFinite(Date.parse(row[field]))||Date.parse(row[field])>Date.parse(row.observed_at))throw Error(`Invalid ${field}`);normalized[field]=new Date(row[field]).toISOString();}
 if(normalized.period_start&&normalized.period_end&&normalized.period_start>normalized.period_end)throw Error('Invalid report period');
 if(kind==='orders'){if(!['pending','paid','shipped','delivered','cancelled','returned'].includes(row.status))throw Error('Unknown order status');normalized.status=row.status;normalized.amount_minor=integer(row.amount_minor,'amount_minor');}
 if(['pricing','returns'].includes(kind)){if(typeof row.sku!=='string'||!row.sku.trim()||row.sku.length>200)throw Error('SKU required');normalized.sku=row.sku;}
 if(kind==='pricing')normalized.price_minor=integer(row.price_minor,'price_minor');
 if(kind==='returns'){normalized.quantity=integer(row.quantity,'quantity');if(normalized.quantity<1)throw Error('Return quantity must be positive');if(!['damaged','defective','not_as_described','wrong_item','unwanted','size_fit','other','unknown'].includes(row.reason_code))throw Error('Unknown return reason code');normalized.reason_code=row.reason_code;}
 if(kind==='inventory')normalized.quantity=integer(row.quantity,'quantity');
 if(kind==='ads'){for(const field of ['spend_minor','impressions','clicks'])normalized[field]=integer(row[field],field);if(normalized.clicks>normalized.impressions)throw Error('Clicks exceed impressions');}
 if(kind==='settlements'){if(!['sale','refund','fee','adjustment','payout'].includes(row.receipt_type))throw Error('Unknown settlement receipt type');normalized.receipt_type=row.receipt_type;normalized.amount_minor=integer(row.amount_minor,'amount_minor',{signed:true});}
 return normalized;
 });
}
