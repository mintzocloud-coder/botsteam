/** Generate only literal source facts. No model or marketplace writes are involved. */
export function generateListingDraft({target,sources,schema}) {
 const fields={},issues=[];
 const definitions=schema?.properties??schema?.fields;
 const required=schema?.required??schema?.required_fields;
 if(!definitions||typeof definitions!=='object'||Array.isArray(definitions)||!Array.isArray(required)||Object.keys(schema).some(key=>!['revision','properties','fields','required','required_fields','type','title','description','additionalProperties','$schema'].includes(key))||!required.every(f=>typeof f==='string'&&Object.hasOwn(definitions,f)))issues.push({code:'SCHEMA_UNAVAILABLE'});
 if(!issues.length){
  for(const [name,rule] of Object.entries(definitions)){
   if(!rule||typeof rule!=='object'||Object.keys(rule).some(key=>!['type','title','description','enum','minLength','maxLength','minimum','maximum','items'].includes(key))||!['string','number','integer','boolean','array'].includes(rule.type)){issues.push({code:'UNSUPPORTED_SCHEMA',field:name});continue;}
   const candidates=[];
   for(const source of sources){const raw=source.content?.fields?.[name];if(raw===undefined)continue;const value=raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.hasOwn(raw,'value')?raw.value:raw;if(value===null||value===undefined)continue;const provenance=raw?.mappingRevision?Object.fromEntries(['sourcePath','sourceStart','sourceEnd','sourceDigest','mappingRevision'].map(key=>[key,raw[key]])):{};candidates.push({value,factuality:'source',sourceAsset:source.source_id,sourceRevision:source.revision,...provenance});}
   if(!candidates.length){if(required.includes(name))issues.push({code:'MISSING_FACT',field:name});continue;}
   const fact=candidates[0];if(candidates.some(c=>JSON.stringify(c.value)!==JSON.stringify(fact.value))){issues.push({code:'CONFLICTING_FACT',field:name});continue;}
   const value=fact.value;
   const valid=rule.type==='array'?Array.isArray(value)&&rule.items?.type==='string'&&Object.keys(rule.items).every(k=>k==='type')&&value.every(v=>typeof v==='string'):rule.type==='integer'?Number.isSafeInteger(value):typeof value===rule.type;
   if(!valid||(typeof value==='string'&&(!value.trim()||(rule.maxLength!==undefined&&value.length>rule.maxLength)||(rule.minLength!==undefined&&value.length<rule.minLength)))||(rule.enum&&!rule.enum.includes(value))||(typeof value==='number'&&(!Number.isFinite(value)||(rule.minimum!==undefined&&value<rule.minimum)||(rule.maximum!==undefined&&value>rule.maximum)))){issues.push({code:'UNSUPPORTED_FACT',field:name});continue;}
   fields[name]=fact;
  }
 }
 return {target,fields,source_refs:[...new Map(sources.flatMap(s=>[{source_id:s.source_id,revision:s.revision},...(s.memberSourceRefs??[])]).map(r=>[r.source_id,r])).values()],issues,generation:{mode:'literal-source-facts',schema_revision:schema?.revision??null},schema_required_fields:required??[]};
}
