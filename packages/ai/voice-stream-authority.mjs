import {transactionalDatabase} from '../../services/api/transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
/** Reuses existing persisted voice lifecycle: revocation/cancel/link/revision changes
 * stop the next audio/caption operation. Provider consent/policy remains server-owned.
 * Streaming captions do not submit messages/tasks or become reviewed transcripts.
 */
export function createVoiceStreamAuthority({db,authorizeProviderConsent}){
 if(typeof authorizeProviderConsent!=='function')throw Error('Current provider consent required');const database=transactionalDatabase(db);
 return async binding=>{
  if(![binding?.organization_id,binding?.actor_id,binding?.session_id].every(uuid)||!Number.isSafeInteger(binding.revision)||binding.kind!=='voice-realtime')return false;
  if(await authorizeProviderConsent(binding)!==true)return false;
  return database.transaction(async tx=>{
   await tx.query("SELECT set_config('app.organization_id',$1,true)",[binding.organization_id]);
   return Boolean((await tx.query("SELECT s.id FROM bt_voice_sessions s JOIN botsteam.memberships m ON m.organization_id=s.organization_id AND m.user_id=s.actor_id AND m.active=true JOIN bt_workspace_threads t ON t.organization_id=s.organization_id AND t.id=s.thread_id AND t.actor_id=s.actor_id WHERE s.organization_id=$1 AND s.actor_id=$2 AND s.id=$3 AND s.revision=$4 AND s.state NOT IN ('cancelled','linked')",[binding.organization_id,binding.actor_id,binding.session_id,binding.revision])).rows.length);
  });
 };
}
