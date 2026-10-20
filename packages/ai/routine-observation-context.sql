ALTER TABLE bt_brief_observations ADD COLUMN routine_revision integer CHECK(routine_revision>0);
-- Historical observations lack an authenticated routine revision and remain withheld.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='bt_brief_observations'::regclass AND contype='u' LOOP EXECUTE format('ALTER TABLE bt_brief_observations DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE bt_brief_observations ADD CONSTRAINT bt_brief_observation_context_key UNIQUE(organization_id,routine_id,source_revision,routine_revision);
