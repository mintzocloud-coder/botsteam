CREATE SCHEMA IF NOT EXISTS commerce;
CREATE TABLE commerce.source_binding (
 tenant_id text NOT NULL, installation_id text NOT NULL, chat_id text NOT NULL,
 supplier_id text NOT NULL, PRIMARY KEY (installation_id,chat_id),
 UNIQUE(tenant_id,installation_id,chat_id)
);
CREATE TABLE commerce.source_record (
 tenant_id text NOT NULL, source_id text NOT NULL, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 content jsonb NOT NULL, PRIMARY KEY(tenant_id,source_id)
);
CREATE TABLE commerce.source_revision (
 tenant_id text NOT NULL, source_id text NOT NULL, revision bigint NOT NULL CHECK(revision>0),
 kind text NOT NULL CHECK(kind IN ('create','edit','delete','late-media')), content jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,source_id,revision),
 FOREIGN KEY(tenant_id,source_id) REFERENCES commerce.source_record(tenant_id,source_id)
);
CREATE TABLE commerce.inbox (
 tenant_id text NOT NULL, installation_id text NOT NULL, chat_id text NOT NULL,
 update_id text NOT NULL, event_revision bigint NOT NULL CHECK(event_revision>0),
 source_id text NOT NULL, source_revision bigint NOT NULL, payload jsonb NOT NULL,
 PRIMARY KEY(installation_id,update_id,event_revision),
 FOREIGN KEY(tenant_id,installation_id,chat_id) REFERENCES commerce.source_binding(tenant_id,installation_id,chat_id),
 FOREIGN KEY(tenant_id,source_id,source_revision) REFERENCES commerce.source_revision(tenant_id,source_id,revision)
);
CREATE TABLE commerce.listing_reservation (
 tenant_id text NOT NULL, provider text NOT NULL, seller_id text NOT NULL, marketplace text NOT NULL, sku text NOT NULL,
 intent_id text NOT NULL, state text NOT NULL DEFAULT 'reserved',
 PRIMARY KEY(tenant_id,provider,seller_id,marketplace,sku)
);
CREATE TABLE commerce.draft (
 tenant_id text NOT NULL, draft_id text NOT NULL, revision bigint NOT NULL DEFAULT 1,
 state text NOT NULL CHECK(state IN ('review','ready','approved','proposed-update')), payload jsonb NOT NULL,
 PRIMARY KEY(tenant_id,draft_id)
);
CREATE TABLE commerce.draft_source (
 tenant_id text NOT NULL, draft_id text NOT NULL, source_id text NOT NULL, source_revision bigint NOT NULL,
 PRIMARY KEY(tenant_id,draft_id,source_id),
 FOREIGN KEY(tenant_id,draft_id) REFERENCES commerce.draft(tenant_id,draft_id),
 FOREIGN KEY(tenant_id,source_id,source_revision) REFERENCES commerce.source_revision(tenant_id,source_id,revision)
);
CREATE TABLE commerce.approval_reference (
 tenant_id text NOT NULL, approval_id text NOT NULL, draft_id text NOT NULL, draft_revision bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','approved','invalidated','executed')), PRIMARY KEY(tenant_id,approval_id,draft_id),
 FOREIGN KEY(tenant_id,draft_id) REFERENCES commerce.draft(tenant_id,draft_id)
);
CREATE FUNCTION commerce.invalidate_source_dependents() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE commerce.approval_reference a SET state='invalidated'
 WHERE a.tenant_id=NEW.tenant_id AND a.state IN ('pending','approved')
 AND EXISTS(SELECT 1 FROM commerce.draft_source d WHERE d.tenant_id=a.tenant_id AND d.draft_id=a.draft_id AND d.source_id=NEW.source_id AND d.source_revision<NEW.revision);
 UPDATE commerce.draft d SET state='review',revision=revision+1
 WHERE d.tenant_id=NEW.tenant_id AND EXISTS(SELECT 1 FROM commerce.draft_source s WHERE s.tenant_id=d.tenant_id AND s.draft_id=d.draft_id AND s.source_id=NEW.source_id AND s.source_revision<NEW.revision);
 RETURN NEW;
END $$;
CREATE TRIGGER source_changed AFTER UPDATE OF revision ON commerce.source_record
FOR EACH ROW WHEN (NEW.revision>OLD.revision) EXECUTE FUNCTION commerce.invalidate_source_dependents();

CREATE FUNCTION commerce.guard_source_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.tenant_id<>OLD.tenant_id OR NEW.source_id<>OLD.source_id OR NEW.revision<>OLD.revision+1 THEN
  RAISE EXCEPTION 'Source changes require next revision and immutable identity';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER source_revision_guard BEFORE UPDATE ON commerce.source_record
FOR EACH ROW EXECUTE FUNCTION commerce.guard_source_revision();

CREATE FUNCTION commerce.immutable_source_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Source history is append only; governed retention requires separate privileged workflow'; END $$;
CREATE TRIGGER source_history_guard BEFORE UPDATE OR DELETE ON commerce.source_revision
FOR EACH ROW EXECUTE FUNCTION commerce.immutable_source_history();

-- API establishes this setting from authenticated server context inside each transaction.
-- Never accept a tenant setting directly from request parameters or reuse pooled session state.
DO $$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['source_binding','source_record','source_revision','inbox','listing_reservation','draft','draft_source','approval_reference'] LOOP
  EXECUTE format('ALTER TABLE commerce.%I ENABLE ROW LEVEL SECURITY',table_name);
  EXECUTE format('ALTER TABLE commerce.%I FORCE ROW LEVEL SECURITY',table_name);
  EXECUTE format('CREATE POLICY tenant_scope ON commerce.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))',table_name);
 END LOOP;
END $$;
