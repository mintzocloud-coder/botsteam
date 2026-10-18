import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const base=new URL('../docs/baseline/',import.meta.url);
const checks=[['Module_Register_96.csv',96],['Master_E2E_Scenarios_60.csv',60],['UX_Acceptance_114.csv',114]];
for(const [file,count] of checks){const text=readFileSync(new URL(file,base),'utf8');const ids=text.replace(/^\uFEFF/,'').split(/\r?\n/).slice(1).filter(Boolean).map(line=>line.split(',')[0]);if(ids.length!==count||new Set(ids).size!==count)throw new Error(`${file} coverage mismatch`);console.log(`${file}: ${count} unique IDs preserved`);}
const spec=readFileSync(new URL('BotsTeam_2_0_Implementation_Specification_v1_1_1.md',base));
if(createHash('sha256').update(spec).digest('hex')!=='006cf2b8245d6b3ebb75fa98ae783de33d467d15fe1d70b1e2adc1699a028398')throw new Error('Authoritative specification changed');
for(let i=1;i<=10;i++)if(!spec.includes(`DEP-${String(i).padStart(2,'0')}`))throw new Error('Missing dependency gate');
console.log('Authoritative specification SHA256 and DEP-01–DEP-10 preserved');
