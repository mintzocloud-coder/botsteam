import {digest} from './index.js';

const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const only=(value,keys)=>Object.keys(value).every(key=>keys.includes(key));
const boundary=(text,index)=>!(index>0&&index<text.length&&/[\uD800-\uDBFF]/u.test(text[index-1])&&/[\uDC00-\uDFFF]/u.test(text[index]));

/** Server-resolved mapping only. Offsets are zero-based UTF-16, end exclusive.
 * No trimming, coercion, parsing, normalization, defaults or inferred facts.
 * The returned projection never mutates the immutable source revision.
 */
export function extractSourceFields({source,mapping}) {
 const fields=Object.create(null),issues=[];
 const held=field=>issues.push({code:'SOURCE_MAPPING_INVALID',source_id:source.source_id,...(field?{field}:{})});
 if(!record(mapping)||!only(mapping,['revision','fields','memberSources'])||typeof mapping.revision!=='string'||!mapping.revision.trim()||!record(mapping.fields)||!Object.keys(mapping.fields).length){
  issues.push({code:mapping==null?'SOURCE_MAPPING_UNAVAILABLE':'SOURCE_MAPPING_INVALID',source_id:source.source_id});
 }else for(const [field,span] of Object.entries(mapping.fields)){
  if(!field||['__proto__','prototype','constructor'].includes(field)||!record(span)||!only(span,['path','start','end'])||!Array.isArray(span.path)||!((span.path.length===1&&['caption','text'].includes(span.path[0]))||(span.path.length===3&&span.path[0]==='items'&&Number.isSafeInteger(span.path[1])&&span.path[1]>=0&&span.path[2]==='caption'&&Array.isArray(mapping.memberSources)&&mapping.memberSources.length===source.content?.items?.length))){held(field);continue;}
  const member=span.path.length===3?mapping.memberSources[span.path[1]]:null;
  const text=span.path.length===3?member?.content?.caption:source.content?.[span.path[0]],{start,end}=span;
  if(typeof text!=='string'||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>text.length||!boundary(text,start)||!boundary(text,end)){held(field);continue;}
  fields[field]={value:text.slice(start,end),sourcePath:[...span.path],sourceStart:start,sourceEnd:end,sourceDigest:digest(source.content),mappingRevision:mapping.revision};
 }
 return {source:{...source,content:{fields},...(Array.isArray(mapping?.memberSources)?{memberSourceRefs:mapping.memberSources.map(s=>({source_id:s.source_id,revision:Number(s.revision)}))}:{})},issues};
}
