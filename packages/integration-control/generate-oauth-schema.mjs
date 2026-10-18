/** Reproduce pinned official plugin tables. Run from repo root after dependency update. */
import {writeFileSync} from 'node:fs';
import {oauthProvider} from '@better-auth/oauth-provider';import {jwt} from 'better-auth/plugins';
const tables={...jwt().schema,...oauthProvider({loginPage:'/login',consentPage:'/consent'}).schema};
let js="// Generated from official @better-auth/oauth-provider + better-auth JWT 1.7.10.\nimport {pgSchema,uuid,text,boolean,timestamp,integer,jsonb} from 'drizzle-orm/pg-core';\nimport {user,session} from '../identity/schema.mjs';\nconst auth=pgSchema('identity');\n";
let sql='-- Generated from official pinned 1.7.10 plugin schema. Existing identity tables required.\n';const indices=[];
for(const [model,{fields,indexes=[]}] of Object.entries(tables)){
 const cols=["id:uuid('id').defaultRandom().primaryKey()"],sqlcols=['"id" uuid PRIMARY KEY DEFAULT gen_random_uuid()'];
 for(const [name,f] of Object.entries(fields)){
  const isUuid=f.references?.field==='id';const kind=isUuid?'uuid':({string:'text',boolean:'boolean',date:'timestamp',number:'integer',json:'jsonb','string[]':'text'}[f.type]);if(!kind)throw Error(f.type);
  let col=`${kind}('${name}'${kind==='timestamp'?',{withTimezone:true}':''})`;
  let type=isUuid?'uuid':({string:'text',boolean:'boolean',date:'timestamptz',number:'integer',json:'jsonb','string[]':'text[]'}[f.type]);
  if(f.type==='string[]')col+='.array()';if(f.required!==false)col+='.notNull()';if(f.unique)col+='.unique()';
  let sqlcol=`"${name}" ${type}${f.required!==false?' NOT NULL':''}${f.unique?' UNIQUE':''}`;
  if(f.defaultValue!==undefined&&typeof f.defaultValue!=='function'){col+=`.default(${JSON.stringify(f.defaultValue)})`;const d=Array.isArray(f.defaultValue)?"'{}'":typeof f.defaultValue==='string'?`'${f.defaultValue.replaceAll("'","''")}'`:JSON.stringify(f.defaultValue);sqlcol+=` DEFAULT ${d}`;}
  if(f.references){const r=f.references;col+=`.references(()=>${r.model}.${r.field}${r.onDelete?`,{onDelete:'${r.onDelete}'}`:''})`;sqlcol+=` REFERENCES identity."${r.model}"("${r.field}")${r.onDelete?' ON DELETE '+r.onDelete.toUpperCase():''}`;}
  cols.push(`${name}:${col}`);sqlcols.push(sqlcol);if(f.index)indices.push(`CREATE INDEX IF NOT EXISTS "${model}_${name}_idx" ON identity."${model}"("${name}");`);
 }
 js+=`export const ${model}=auth.table('${model}',{${cols.join(',')}});\n`;sql+=`CREATE TABLE IF NOT EXISTS identity."${model}" (\n ${sqlcols.join(',\n ')}\n);\n`;
 for(const [i,index] of indexes.entries())indices.push(`CREATE ${index.unique?'UNIQUE ':''}INDEX IF NOT EXISTS "${model}_compound_${i}" ON identity."${model}"(${index.fields.map(f=>'"'+f+'"').join(',')});`);
}
writeFileSync(new URL('./oauth-schema.mjs',import.meta.url),js);writeFileSync(new URL('./003_official_oauth_identity.sql',import.meta.url),sql+indices.join('\n')+'\n');
