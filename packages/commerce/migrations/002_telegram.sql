CREATE TABLE commerce.telegram_link_nonce (
 token_hash text PRIMARY KEY, tenant_id text NOT NULL, principal_id text NOT NULL, installation_id text NOT NULL,
 supplier_id text NOT NULL, expires_at bigint NOT NULL, consumed_at bigint,
 consumed_chat_id text, consumed_update_id text
);
CREATE TABLE commerce.intake_candidate (
 tenant_id text NOT NULL, supplier_id text NOT NULL, content_hash text NOT NULL, source_id text NOT NULL,
 PRIMARY KEY(tenant_id,supplier_id,content_hash),
 FOREIGN KEY(tenant_id,source_id) REFERENCES commerce.source_record(tenant_id,source_id)
);
CREATE TABLE commerce.intake_job (
 tenant_id text NOT NULL, source_id text NOT NULL, state text NOT NULL DEFAULT 'queued',
 PRIMARY KEY(tenant_id,source_id), FOREIGN KEY(tenant_id,source_id) REFERENCES commerce.source_record(tenant_id,source_id)
);
DO $$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['telegram_link_nonce','intake_candidate','intake_job'] LOOP
 EXECUTE format('ALTER TABLE commerce.%I ENABLE ROW LEVEL SECURITY',table_name);
 EXECUTE format('ALTER TABLE commerce.%I FORCE ROW LEVEL SECURITY',table_name);
 EXECUTE format('CREATE POLICY tenant_scope ON commerce.%I USING (tenant_id=current_setting(''app.tenant_id'',true)) WITH CHECK(tenant_id=current_setting(''app.tenant_id'',true))',table_name);
 END LOOP;
END $$;
