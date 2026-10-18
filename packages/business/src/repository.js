import {randomUUID} from 'node:crypto';
/** PostgreSQL repository. resolveSession MUST be a server-owned authenticated context resolver.
 * Never construct a repository from request body claims. pg.Pool and PGlite are supported.
 */
export class BusinessRepository {
  #db; #resolve;
  constructor(db, resolveSession) { if(typeof resolveSession!=='function') throw Error('authenticated session resolver required'); this.#db=db;this.#resolve=resolveSession; }
  #session(permission) {
    const s=this.#resolve();
    if(!s?.tenantId||!s.actorId||!s.capabilities?.includes(permission))throw Error('permission denied');
    return {tenantId:s.tenantId,actorId:s.actorId};
  }
  assertPrincipal(principal,permission='business:read'){const s=this.#session(permission);if(s.tenantId!==principal.tenantId||s.actorId!==principal.actorId)throw Error('repository principal mismatch');}
  async migrate() {
    const sql=`CREATE TABLE IF NOT EXISTS business_records (
      tenant_id text NOT NULL, id text NOT NULL, revision integer NOT NULL CHECK(revision > 0),
      body jsonb NOT NULL, PRIMARY KEY(tenant_id,id),
      CHECK(body->>'tenantId'=tenant_id), CHECK((body->>'revision')::integer=revision));
      CREATE TABLE IF NOT EXISTS business_outbox (
      tenant_id text NOT NULL, id text NOT NULL, record_id text NOT NULL,
      revision integer NOT NULL CHECK(revision > 0), state text NOT NULL CHECK(state='held'),
      PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,record_id) REFERENCES business_records(tenant_id,id));
      CREATE TABLE IF NOT EXISTS business_audit (
      tenant_id text NOT NULL,id text NOT NULL,record_id text NOT NULL,actor_id text NOT NULL,
      revision integer NOT NULL,event text NOT NULL,PRIMARY KEY(tenant_id,id),
      FOREIGN KEY(tenant_id,record_id) REFERENCES business_records(tenant_id,id));`;
    for(const statement of sql.split(";").filter(x=>x.trim())) await this.#db.query(statement);
  }
  async #transaction(fn) {
    if(typeof this.#db.transaction==='function')return this.#db.transaction(fn);
    const client=typeof this.#db.connect==='function'?await this.#db.connect():this.#db;
    try {await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}
    catch(e){await client.query('ROLLBACK');throw e;}
    finally{if(client!==this.#db)client.release();}
  }
  #source(source,tenantId) {
    if(source?.authorized!==true||!source.id||!Number.isInteger(source.revision)||source.revision<1)throw Error('authorized versioned source required');
    if(source.tenantId&&source.tenantId!==tenantId)throw Error('source tenant mismatch');
  }
  async #events(tx,s,id,revision,event) {
    await tx.query('INSERT INTO business_outbox(tenant_id,id,record_id,revision,state) VALUES($1,$2,$3,$4,$5)',[s.tenantId,randomUUID(),id,revision,'held']);
    await tx.query('INSERT INTO business_audit(tenant_id,id,record_id,actor_id,revision,event) VALUES($1,$2,$3,$4,$5,$6)',[s.tenantId,randomUUID(),id,s.actorId,revision,event]);
  }
  async create(record) {
    const s=this.#session('business:write');if(record.tenantId!==s.tenantId)throw Error('tenant mismatch');this.#source(record.source,s.tenantId);
    if(!record.id||record.revision!==1)throw Error('initial record version required');
    const body={id:record.id,tenantId:s.tenantId,revision:1,source:structuredClone(record.source),kind:record.kind,payload:structuredClone(record.payload),actorId:s.actorId,state:'draft'};
    return this.#transaction(async tx=>{await tx.query('INSERT INTO business_records(tenant_id,id,revision,body) VALUES($1,$2,1,$3::jsonb)',[s.tenantId,body.id,JSON.stringify(body)]);await this.#events(tx,s,body.id,1,'created');return body;});
  }
  async read(id) {
    const s=this.#session('business:read');const r=await this.#db.query('SELECT body FROM business_records WHERE tenant_id=$1 AND id=$2',[s.tenantId,id]);return r.rows[0]?.body??null;
  }
  async update(id,expectedRevision,payload) {
    const s=this.#session('business:write');if(!Number.isInteger(expectedRevision)||expectedRevision<1)throw Error('invalid version');
    return this.#transaction(async tx=>{
      const r=await tx.query('UPDATE business_records SET revision=revision+1, body=body || jsonb_build_object(\'revision\',revision+1,\'payload\',$4::jsonb,\'actorId\',$5::text) WHERE tenant_id=$1 AND id=$2 AND revision=$3 RETURNING body',[s.tenantId,id,expectedRevision,JSON.stringify(payload),s.actorId]);
      if(!r.rows.length)throw Error('record missing or stale version');await this.#events(tx,s,id,expectedRevision+1,'updated');return r.rows[0].body;
    });
  }
  async restore(bundle) {
    const s=this.#session('business:write');
    if(bundle.schemaVersion!==1||bundle.tenantId!==s.tenantId||!Array.isArray(bundle.records)||!Array.isArray(bundle.audit))throw Error('tenant or restore schema mismatch');
    for(const record of bundle.records){if(record.tenantId!==s.tenantId||!record.id||!Number.isInteger(record.revision)||record.revision<1)throw Error('restore record tenant/version mismatch');this.#source(record.source,s.tenantId);}
    if(bundle.audit.some(e=>!bundle.records.some(r=>r.id===e.recordId)||!e.actorId||!Number.isInteger(e.revision)))throw Error('restore audit evidence mismatch');
    return this.#transaction(async tx=>{
      for(const record of bundle.records){
        const body={id:record.id,tenantId:s.tenantId,revision:record.revision,source:structuredClone(record.source),kind:record.kind,payload:structuredClone(record.payload),actorId:s.actorId,state:'draft',importEvidence:bundle.audit.filter(e=>e.recordId===record.id)};
        await tx.query('INSERT INTO business_records(tenant_id,id,revision,body) VALUES($1,$2,$3,$4::jsonb)',[s.tenantId,body.id,body.revision,JSON.stringify(body)]);
        await this.#events(tx,s,body.id,body.revision,'restored');
      }
      return {restored:bundle.records.length};
    });
  }
  async outbox() {const s=this.#session('business:read');return (await this.#db.query('SELECT id,record_id AS "recordId",revision,state FROM business_outbox WHERE tenant_id=$1 ORDER BY record_id,revision',[s.tenantId])).rows;}
  async export() {
    const s=this.#session('business:read');
    return this.#transaction(async tx=>({schemaVersion:1,tenantId:s.tenantId,records:(await tx.query('SELECT body FROM business_records WHERE tenant_id=$1 ORDER BY id',[s.tenantId])).rows.map(r=>r.body),audit:(await tx.query('SELECT record_id AS "recordId",actor_id AS "actorId",revision,event FROM business_audit WHERE tenant_id=$1 ORDER BY record_id,revision',[s.tenantId])).rows}));
  }
}
