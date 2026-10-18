ALTER TABLE commerce.telegram_album ADD COLUMN IF NOT EXISTS duplicate_source_id text;
ALTER TABLE commerce.telegram_album ADD COLUMN IF NOT EXISTS duplicate_source_revision bigint;
ALTER TABLE commerce.intake_candidate ADD COLUMN IF NOT EXISTS source_revision bigint;
ALTER TABLE commerce.intake_candidate ADD CONSTRAINT intake_candidate_revision_ref
 FOREIGN KEY(tenant_id,source_id,source_revision) REFERENCES commerce.source_revision(tenant_id,source_id,revision);
