import {NativeConnection,Worker} from '@temporalio/worker';
import {fileURLToPath} from 'node:url';
/** Activities supplied by composition root must implement DB journal/policy adapters. No live defaults. */
export async function startWorker({address='localhost:7233',namespace='default',activities,taskQueue='botsteam-governed',connectionOptions={}}){
 const required=['planBounded','project','closeTask','recheckAuthority','dispatchJournaled','verifyIndependent'];
 for(const name of required)if(typeof activities?.[name]!=='function')throw new Error(`Missing activity ${name}`);
 const connection=await NativeConnection.connect({address,...connectionOptions});
 const worker=await Worker.create({connection,namespace,taskQueue,workflowsPath:fileURLToPath(new URL('./workflows.mjs',import.meta.url)),activities,maxConcurrentActivityTaskExecutions:2});
 return {worker,connection,run:()=>worker.run()};
}
