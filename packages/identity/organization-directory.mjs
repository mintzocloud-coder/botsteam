import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {transactionalDatabase} from '../../services/api/transaction.mjs';
export const organizationDirectoryMigration=readFileSync(new URL('./organization-directory.sql',import.meta.url),'utf8');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
/** Separate identity service DB and tenant runtime DB; constructors never migrate.
 * Directory presence is discovery only. Every consumer must recheck tenant membership. */
export function createIdentityDirectory({identityDb,tenantDb}) {
 const identity=transactionalDatabase(identityDb),tenant=transactionalDatabase(tenantDb);
 const listOrganizations=async({userId})=>{
  if(!uuid.test(userId??''))return [];
  return identity.transaction(async tx=>(await tx.query("SELECT organization_id AS id,name,timezone FROM identity.organization_directory WHERE user_id=$1 AND state='active' ORDER BY created_at,organization_id",[userId])).rows);
 };
 return {listOrganizations,defaultOrganization:async input=>(await listOrganizations(input))[0]?.id,
 async createOrganization({userId,name,timezone,idempotencyKey}){
  if(!uuid.test(userId??'')||typeof name!=='string'||!name.trim()||name.trim().length>120||typeof timezone!=='string'||timezone.length>80||typeof idempotencyKey!=='string'||!/^[\x21-\x7e]{8,200}$/.test(idempotencyKey))fail(400,'INVALID_ORGANIZATION_REQUEST');
  try{new Intl.DateTimeFormat('en',{timeZone:timezone});}catch{fail(400,'INVALID_ORGANIZATION_REQUEST');}
  name=name.trim();const digest=createHash('sha256').update(JSON.stringify({name,timezone})).digest('hex');
  // Commit a stable recovery identity before touching the tenant database.
  await identity.transaction(tx=>tx.query("INSERT INTO identity.organization_directory(user_id,idempotency_key,organization_id,request_hash,name,timezone,state) VALUES($1,$2,$3,$4,$5,$6,'pending') ON CONFLICT(user_id,idempotency_key) DO NOTHING",[userId,idempotencyKey,randomUUID(),digest,name,timezone]));
  return identity.transaction(async tx=>{
   const row=(await tx.query('SELECT * FROM identity.organization_directory WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE',[userId,idempotencyKey])).rows[0];
   if(row.request_hash!==digest)fail(409,'IDEMPOTENCY_CONFLICT');
   // Replay safely repairs a pending index after a committed tenant transaction.
   await tenant.transaction(async c=>{
    await c.query("SELECT set_config('app.organization_id',$1,true)",[row.organization_id]);
    await c.query('INSERT INTO botsteam.organizations(id,organization_id,created_by) VALUES($1,$1,$2) ON CONFLICT(id) DO NOTHING',[row.organization_id,userId]);
    await c.query("INSERT INTO botsteam.memberships(id,organization_id,user_id,role,created_by) VALUES($1,$2,$3,'owner',$3) ON CONFLICT(organization_id,user_id) DO NOTHING",[randomUUID(),row.organization_id,userId]);
    const member=(await c.query('SELECT role,active FROM botsteam.memberships WHERE organization_id=$1 AND user_id=$2',[row.organization_id,userId])).rows[0];
    if(member?.role!=='owner'||member.active!==true)fail(403,'ORGANIZATION_OWNER_REQUIRED');
    for(const [kind,body] of [['context',{profile:{name},goals:[],facts:[]}],['settings',{timezone,locale:'en-IN',notifications:{in_app:true,email:false}}]])await c.query('INSERT INTO botsteam.platform_records(id,organization_id,kind,body,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[randomUUID(),row.organization_id,kind,JSON.stringify(body),userId]);
   });
   await tx.query("UPDATE identity.organization_directory SET state='active' WHERE user_id=$1 AND idempotency_key=$2",[userId,idempotencyKey]);
   return {id:row.organization_id,name:row.name,timezone:row.timezone};
  });
 }};
}
