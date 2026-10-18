CREATE TABLE commerce.telegram_album (
 tenant_id text NOT NULL, installation_id text NOT NULL, chat_id text NOT NULL, album_id text NOT NULL,
 source_id text NOT NULL, state text NOT NULL CHECK(state IN ('assembling','finalized')),
 window_started_at bigint NOT NULL, last_at bigint NOT NULL, due_at bigint NOT NULL,
 review_required boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,installation_id,chat_id,album_id),
 FOREIGN KEY(tenant_id,installation_id,chat_id) REFERENCES commerce.source_binding(tenant_id,installation_id,chat_id)
);
CREATE TABLE commerce.telegram_album_item (
 tenant_id text NOT NULL, installation_id text NOT NULL, chat_id text NOT NULL, album_id text NOT NULL,
 message_id text NOT NULL, source_id text NOT NULL, source_revision bigint NOT NULL,
 PRIMARY KEY(tenant_id,installation_id,chat_id,album_id,message_id),
 FOREIGN KEY(tenant_id,installation_id,chat_id,album_id) REFERENCES commerce.telegram_album(tenant_id,installation_id,chat_id,album_id),
 FOREIGN KEY(tenant_id,source_id,source_revision) REFERENCES commerce.source_revision(tenant_id,source_id,revision)
);
CREATE TABLE commerce.telegram_chat_rights (
 tenant_id text NOT NULL, installation_id text NOT NULL, chat_id text NOT NULL, principal_id text NOT NULL,
 bot_id text NOT NULL, actor_id text NOT NULL, observed_at bigint NOT NULL, evidence jsonb NOT NULL,
 PRIMARY KEY(tenant_id,installation_id,chat_id),
 FOREIGN KEY(tenant_id,installation_id,chat_id) REFERENCES commerce.source_binding(tenant_id,installation_id,chat_id)
);
CREATE INDEX telegram_album_due ON commerce.telegram_album(due_at) WHERE state='assembling';
DO $$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['telegram_album','telegram_album_item','telegram_chat_rights'] LOOP
 EXECUTE format('ALTER TABLE commerce.%I ENABLE ROW LEVEL SECURITY',table_name);
 EXECUTE format('ALTER TABLE commerce.%I FORCE ROW LEVEL SECURITY',table_name);
 EXECUTE format('CREATE POLICY tenant_scope ON commerce.%I USING (tenant_id=current_setting(''app.tenant_id'',true)) WITH CHECK(tenant_id=current_setting(''app.tenant_id'',true))',table_name);
 END LOOP;
END $$;
