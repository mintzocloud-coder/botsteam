/** Embedded PostgreSQL diagnostic only. Reuses existing customer identity schema. */
import {PGlite} from '@electric-sql/pglite';import {drizzle} from 'drizzle-orm/pglite';import {drizzleAdapter} from 'better-auth/adapters/drizzle';import {readFile} from 'node:fs/promises';
import * as identitySchema from '../identity/schema.mjs';import * as oauthSchema from './oauth-schema.mjs';import {createIntegrationOAuth} from './oauth.mjs';
export async function createFixtureOAuthIdentity({dataDir,client:existingClient,...options}){
 const client=existingClient??new PGlite(dataDir);await client.exec(await readFile(new URL('../identity/identity.sql',import.meta.url),'utf8'));await client.exec(await readFile(new URL('./003_official_oauth_identity.sql',import.meta.url),'utf8'));
 const schema={...identitySchema,...oauthSchema};const database=drizzleAdapter(drizzle(client,{schema}),{provider:'pg',schema});const composition=createIntegrationOAuth({...options,database});await composition.auth.$context;
 return {...composition,client,close:()=>existingClient?Promise.resolve():client.close()};
}
