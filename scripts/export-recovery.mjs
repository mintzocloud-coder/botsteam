import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
// Text chunks remain recoverable through UTF-8-only cloud GitHub connectors.
// Export includes committed branches; it does not capture ignored runtime secrets.
const destination=resolve(process.argv[2]??'checkpoints/recovery');
const temporary=await mkdtemp(join(tmpdir(),'botsteam-recovery-'));
try{
 const bundle=join(temporary,'source.bundle');
 execFileSync('git',['bundle','create',bundle,'--branches']);
 execFileSync('git',['bundle','verify',bundle],{stdio:'pipe'});
 const bytes=await readFile(bundle),encoded=bytes.toString('base64');
 await mkdir(destination,{recursive:true});const chunks=[];
 for(let offset=0;offset<encoded.length;offset+=65536){const name=`source-${String(chunks.length).padStart(3,'0')}.b64`;const text=encoded.slice(offset,offset+65536);await writeFile(join(destination,name),text);chunks.push({name,sha256:createHash('sha256').update(text).digest('hex')});}
 const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 await writeFile(join(destination,'manifest.json'),JSON.stringify({schema:1,head,bundle_sha256:createHash('sha256').update(bytes).digest('hex'),bundle_bytes:bytes.length,chunks,restore:'Concatenate chunks in listed order, base64 decode to source.bundle, verify SHA256, then git clone source.bundle and checkout the recorded head.'},null,2)+'\n');
 console.log(`Verified recovery export: ${chunks.length} text chunks, head ${head}`);
}finally{await rm(temporary,{recursive:true,force:true});}
