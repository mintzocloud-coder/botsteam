CREATE TABLE commerce.quarantine_asset (
 tenant_id text NOT NULL, asset_id text NOT NULL, digest text NOT NULL, byte_size bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('held','rejected','ready')), mime text, reason text NOT NULL,
 scanner_evidence jsonb, metadata jsonb NOT NULL DEFAULT '{}', revision bigint NOT NULL DEFAULT 1,
 PRIMARY KEY(tenant_id,asset_id), CHECK(byte_size>=0)
);
CREATE TABLE commerce.grouping_review (
 tenant_id text NOT NULL, review_id text NOT NULL, revision bigint NOT NULL DEFAULT 1,
 state text NOT NULL CHECK(state IN ('review','confirmed')), proposed jsonb NOT NULL,
 evidence jsonb NOT NULL, source_refs jsonb NOT NULL, confirmed_by text,
 PRIMARY KEY(tenant_id,review_id)
);
DO $$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['quarantine_asset','grouping_review'] LOOP
 EXECUTE format('ALTER TABLE commerce.%I ENABLE ROW LEVEL SECURITY',table_name);
 EXECUTE format('ALTER TABLE commerce.%I FORCE ROW LEVEL SECURITY',table_name);
 EXECUTE format('CREATE POLICY tenant_scope ON commerce.%I USING (tenant_id=current_setting(''app.tenant_id'',true)) WITH CHECK(tenant_id=current_setting(''app.tenant_id'',true))',table_name);
 END LOOP;
END $$;
CREATE FUNCTION commerce.invalidate_grouping_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE commerce.grouping_review g SET state='review',revision=revision+1,confirmed_by=NULL
 WHERE g.tenant_id=NEW.tenant_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(g.source_refs) s WHERE s->>'sourceId'=NEW.source_id AND (s->>'revision')::bigint<NEW.revision);
 RETURN NEW;
END $$;
CREATE TRIGGER grouping_source_changed AFTER UPDATE OF revision ON commerce.source_record
FOR EACH ROW WHEN(NEW.revision>OLD.revision) EXECUTE FUNCTION commerce.invalidate_grouping_review();
