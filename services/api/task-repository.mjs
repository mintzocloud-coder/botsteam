import {randomUUID,createHash} from 'node:crypto';
import {eventSchema,DomainError} from '../../packages/contracts/index.mjs';
import {transactionalDatabase} from './transaction.mjs';
import {canonicalize} from '../../packages/policy/index.mjs';
export const taskMigration=`
CREATE TABLE bt_task_keys (
 organization_id uuid NOT NULL,actor_id uuid NOT NULL,idempotency_key text NOT NULL,
 PRIMARY KEY(organization_id,actor_id,idempotency_key)
);
CREATE TABLE bt_task_commands (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,payload jsonb NOT NULL,
 correlation_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,id)
);
CREATE TABLE bt_tasks (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, actor_id uuid NOT NULL,
 idempotency_key text NOT NULL, command_hash text NOT NULL,
 command_id uuid NOT NULL,FOREIGN KEY(organization_id,command_id) REFERENCES bt_task_commands(organization_id,id),
 objective text NOT NULL CHECK(length(objective)>0), state text NOT NULL CHECK(state IN ('queued','running','waiting-approval','waiting-provider','unknown-effect','verifying','completed-verified','failed','cancelled')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), evidence_refs jsonb NOT NULL DEFAULT '[]', result jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,actor_id,idempotency_key),UNIQUE(organization_id,id)
);
CREATE TABLE bt_task_outbox (
 event_id uuid PRIMARY KEY, organization_id uuid NOT NULL, task_id uuid NOT NULL,
 event_type text NOT NULL, schema_version integer NOT NULL CHECK(schema_version=1), payload jsonb NOT NULL,
 published_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,task_id) REFERENCES bt_tasks(organization_id,id), UNIQUE(task_id,event_type)
);
ALTER TABLE bt_task_keys ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_task_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY task_key_tenant ON bt_task_keys USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE bt_task_commands ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_task_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY command_tenant ON bt_task_commands USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE bt_tasks ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY task_tenant ON bt_tasks USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE bt_task_outbox ENABLE ROW LEVEL SECURITY;ALTER TABLE bt_task_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY task_outbox_tenant ON bt_task_outbox USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
`;
// db.transaction follows PGlite's transaction API; production pg adapter must check out
// one client and provide this exact transaction interface, never a shared pool query.
export class PostgresTaskRepository {
 constructor(db){this.db=transactionalDatabase(db);}
 async accept(p,command){
 p={...p,organization_id:p.organization_id.toLowerCase(),user_id:p.user_id.toLowerCase()};
 const hash=createHash('sha256').update(canonicalize(command.payload)).digest('hex');
 return this.db.transaction(async tx=>{
 await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);
 await tx.query('INSERT INTO bt_task_keys(organization_id,actor_id,idempotency_key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[p.organization_id,p.user_id,command.idempotency_key]);
 await tx.query('SELECT * FROM bt_task_keys WHERE organization_id=$1 AND actor_id=$2 AND idempotency_key=$3 FOR UPDATE',[p.organization_id,p.user_id,command.idempotency_key]);
 const existing=(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND idempotency_key=$3',[p.organization_id,p.user_id,command.idempotency_key])).rows[0];
 if(existing){if(existing.command_hash!==hash)throw new DomainError('IDEMPOTENCY_CONFLICT','Key was used with a different payload');return this.#safe(existing);}
 const id=randomUUID();
 await tx.query('INSERT INTO bt_task_commands(id,organization_id,actor_id,payload,correlation_id) VALUES($1,$2,$3,$4,$5)',[command.command_id,p.organization_id,p.user_id,JSON.stringify(command.payload),command.correlation_id]);
 const inserted=await tx.query("INSERT INTO bt_tasks(id,organization_id,actor_id,idempotency_key,command_hash,objective,command_id,state) VALUES($1,$2,$3,$4,$5,$6,$7,'queued') ON CONFLICT(organization_id,actor_id,idempotency_key) DO NOTHING RETURNING *",[id,p.organization_id,p.user_id,command.idempotency_key,hash,command.payload.objective,command.command_id]);
 const row=inserted.rows[0]??(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND actor_id=$2 AND idempotency_key=$3',[p.organization_id,p.user_id,command.idempotency_key])).rows[0];
 if(row.command_hash!==hash)throw new DomainError('IDEMPOTENCY_CONFLICT','Key was used with a different payload');
 const eventId=randomUUID(),occurredAt=new Date(row.created_at).toISOString();
 const event=eventSchema.parse({event_id:eventId,event_type:'task.queued',schema_version:1,organization_id:p.organization_id,aggregate_id:row.id,aggregate_revision:row.revision,occurred_at:occurredAt,received_at:occurredAt,actor_ref:p.user_id,correlation_id:command.correlation_id,causation_id:command.command_id,payload:{taskRef:row.id,organizationId:p.organization_id,commandRef:command.command_id},evidence_refs:[]});
 if(inserted.rows.length)await tx.query("INSERT INTO bt_task_outbox(event_id,organization_id,task_id,event_type,schema_version,payload) VALUES($1,$2,$3,'task.queued',1,$4)",[eventId,p.organization_id,row.id,JSON.stringify(event)]);
 return this.#safe(row);
 });
 }
 #safe(row){if(!row)return null;const {command_hash,idempotency_key,...safe}=row;return {...safe,created_at:new Date(safe.created_at).toISOString()};}
 async #read(p,work){return this.db.transaction(async tx=>{await tx.query("SELECT set_config('app.organization_id',$1,true)",[p.organization_id]);return work(tx);});}
 async project(p,id,expectedRevision,event){
 const transitions={'queued':['running','cancelled','failed'],'running':['waiting-approval','waiting-provider','unknown-effect','verifying','failed','cancelled'],'waiting-approval':['running','failed','cancelled'],'waiting-provider':['running','verifying','failed','cancelled'],'unknown-effect':['verifying','failed'],'verifying':['completed-verified','waiting-provider','failed','unknown-effect']};
 return this.#read(p,async tx=>{const row=(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE',[p.organization_id,id])).rows[0];if(!row||row.revision!==expectedRevision)throw Error('Task revision conflict');if(!transitions[row.state]?.includes(event.state))throw Error('Invalid task transition');const refs=event.evidence_refs??[];if(!Array.isArray(refs)||refs.some(x=>typeof x!=='string'||!x)||event.state==='completed-verified'&&refs.length===0)throw Error('Verification evidence required');return this.#safe((await tx.query('UPDATE bt_tasks SET state=$3,revision=revision+1,evidence_refs=$4,result=$5 WHERE organization_id=$1 AND id=$2 RETURNING *',[p.organization_id,id,event.state,JSON.stringify(refs),JSON.stringify(event.result??null)])).rows[0]);});
 }
 async pendingOutbox(p,limit=20){if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid outbox limit');return this.#read(p,async tx=>(await tx.query('SELECT event_id,payload FROM bt_task_outbox WHERE organization_id=$1 AND published_at IS NULL ORDER BY created_at,event_id LIMIT $2',[p.organization_id,limit])).rows);}
 async ackOutbox(p,id){return this.#read(p,tx=>tx.query('UPDATE bt_task_outbox SET published_at=now() WHERE organization_id=$1 AND event_id=$2 AND published_at IS NULL',[p.organization_id,id]));}
 async list(p){return this.#read(p,async tx=>(await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 ORDER BY created_at,id',[p.organization_id])).rows.map(r=>this.#safe(r)));}
 async resolveCommand(p,id){return this.#read(p,async tx=>(await tx.query('SELECT id,organization_id,actor_id,payload,correlation_id FROM bt_task_commands WHERE organization_id=$1 AND id=$2',[p.organization_id,id])).rows[0]??null);}
 async get(p,id){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return null;return this.#read(p,async tx=>this.#safe((await tx.query('SELECT * FROM bt_tasks WHERE organization_id=$1 AND id=$2',[p.organization_id,id])).rows[0]));}
}
