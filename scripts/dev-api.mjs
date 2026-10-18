import {mkdir,readFile,writeFile} from 'node:fs/promises';import {randomBytes} from 'node:crypto';import {resolve} from 'node:path';
import {createDevelopmentRuntime} from '../services/api/development.mjs';
const port=Number(process.env.BOTSTEAM_API_PORT??4100);if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('Invalid development port');
const dir=resolve('.dev');await mkdir(dir,{recursive:true});let secret;try{secret=await readFile(resolve(dir,'identity-secret'),'utf8');}catch(error){if(error.code!=='ENOENT')throw error;secret=randomBytes(48).toString('base64url');await writeFile(resolve(dir,'identity-secret'),secret,{mode:0o600,flag:'wx'});}
let adminOptions;if(process.env.BOTSTEAM_ENABLE_ADMIN==='1'){let adminSecret;try{adminSecret=await readFile(resolve(dir,'admin-secret'),'utf8');}catch(error){if(error.code!=='ENOENT')throw error;adminSecret=randomBytes(48).toString('base64url');await writeFile(resolve(dir,'admin-secret'),adminSecret,{mode:0o600,flag:'wx'});}adminOptions={dataDir:resolve(dir,'admin-postgres'),secret:adminSecret};}
const webOrigin=process.env.BOTSTEAM_WEB_ORIGIN??'http://localhost:3000';
const app=await createDevelopmentRuntime({dataDir:resolve(dir,'postgres'),baseURL:`http://localhost:${port}`,secret,adminOptions,trustedWebOrigins:[webOrigin],fixtureAiStaff:process.env.BOTSTEAM_FIXTURE_AI_STAFF==='1'});
await new Promise(r=>app.server.listen(port,'127.0.0.1',r));
console.log(`BotsTeam non-production API: http://localhost:${port}`);console.log('Embedded PostgreSQL development mode. No marketplace connectors or paid billing active.');
console.log(process.env.BOTSTEAM_FIXTURE_AI_STAFF==='1'?'Fixture AI Staff rights enabled; no paid subscription is represented.':'AI Staff execution rights are disabled until verified entitlements are configured.');
console.log('Temporal worker must be configured separately; submitted work remains queued.');
let closing=false;async function close(){if(closing)return;closing=true;await new Promise(r=>app.server.close(r));await app.close();}process.once('SIGINT',close);process.once('SIGTERM',close);
