const origins=Object.freeze({NA:'https://sellingpartnerapi-na.amazon.com',EU:'https://sellingpartnerapi-eu.amazon.com',FE:'https://sellingpartnerapi-fe.amazon.com'});
const fail=()=>{throw Error('Amazon read request or response denied');};
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const only=(x,keys)=>{if(!object(x)||Object.keys(x).some(k=>!keys.includes(k)))fail();};
const text=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\x00-\x1f]/.test(x);
/** Fixed official GET operations. Binding and token callback are server-owned.
 * No writes, restricted buyer/address data, caller pagination tokens or arbitrary URLs.
 */
export function createAmazonOperationalReadClient({region,sellerId,marketplaceId,accessToken,fetchImpl=fetch,evidenceLevel=fetchImpl===fetch?'live-read':'fixture',maxPages=3,maxItems=300,maxResponseBytes=1048576}) {
 if(!Object.hasOwn(origins,region)||!text(sellerId)||!text(marketplaceId)||!/^[A-Za-z0-9_-]+$/.test(sellerId)||!/^[A-Za-z0-9_-]+$/.test(marketplaceId)||typeof accessToken!=='function'||typeof fetchImpl!=='function'||!['fixture','live-read'].includes(evidenceLevel)||!Number.isInteger(maxPages)||maxPages<1||maxPages>5||!Number.isInteger(maxItems)||maxItems<1||maxItems>500||!Number.isInteger(maxResponseBytes)||maxResponseBytes<1||maxResponseBytes>4194304)fail();
 const get=async(path,query)=>{
  const url=new URL(path,origins[region]);url.search=new URLSearchParams(query).toString();
  const token=await accessToken();if(typeof token!=='string'||!token)fail();
  let response;try{response=await fetchImpl(url.href,{method:'GET',redirect:'error',headers:{'x-amz-access-token':token,accept:'application/json'},signal:AbortSignal.timeout(15000)});}catch{fail();}
  if(!response.ok)throw Error(`Amazon read failed (${response.status})`);
  const reader=response.body?.getReader();if(!reader)fail();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxResponseBytes){await reader.cancel();fail();}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail();}if(!object(body)||body.errors?.length)fail();
  return {body,receipt:response.headers.get('x-amzn-requestid')};
 };
 const pages=async(path,base,decode,tokenKey)=>{
  const items=[],receipts=[],seen=new Set();let next,complete=false,count=0;
  for(;count<maxPages;){const {body,receipt}=await get(path,{...base,...(next?{[tokenKey]:next}:{})});count++;const decoded=decode(body);if(!Array.isArray(decoded.items)||decoded.items.some(x=>!object(x)))fail();receipts.push(receipt);
   if(items.length+decoded.items.length>maxItems)fail();items.push(...decoded.items);next=decoded.next;
   if(next===undefined||next===null||next===''){complete=true;break;}if(typeof next!=='string'||next.length>4096||seen.has(next))fail();seen.add(next);
  }
  return {ok:true,read_only:true,evidence_level:evidenceLevel,marketplaceId,items,pages:count,complete,truncated:!complete,receipts};
 };
 return Object.freeze({
  async inventorySummaries(input={}){
   only(input,['details']);if(input.details!==undefined&&typeof input.details!=='boolean')fail();
   return pages('/fba/inventory/v1/summaries',{details:String(input.details??false),granularityType:'Marketplace',granularityId:marketplaceId,marketplaceIds:marketplaceId},body=>{
    if(body.payload?.granularity?.granularityType!=='Marketplace'||body.payload.granularity.granularityId!==marketplaceId)fail();return {items:body.payload.inventorySummaries,next:body.pagination?.nextToken};
   },'nextToken');
  },
  async listing(input){
   only(input,['sku']);if(!text(input.sku)||['.','..'].includes(input.sku))fail();
   const {body,receipt}=await get(`/listings/2021-08-01/items/${encodeURIComponent(sellerId)}/${encodeURIComponent(input.sku)}`,{marketplaceIds:marketplaceId,includedData:'summaries'});
   if(body.sku!==input.sku||!Array.isArray(body.summaries)||body.summaries.some(s=>!object(s)||s.marketplaceId!==marketplaceId))fail();
   return {ok:true,read_only:true,evidence_level:evidenceLevel,marketplaceId,sku:body.sku,summaries:body.summaries,receipt};
  }
 });
}
