/** Non-production embedded PostgreSQL fixture; never a production deployment claim. */
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {drizzleAdapter} from 'better-auth/adapters/drizzle';
import {readFile} from 'node:fs/promises';
import * as schema from './schema.mjs';
import {createIdentity} from './index.mjs';
export async function createFixturePostgresIdentity({dataDir,...options}){
 const client=new PGlite(dataDir);await client.exec(await readFile(new URL('./identity.sql',import.meta.url),'utf8'));
 const database=drizzleAdapter(drizzle(client,{schema}),{provider:'pg',schema});
 return {auth:createIdentity({...options,database}),client,close:()=>client.close()};
}
