BEGIN;
ALTER TABLE botsteam.personal_data_artifacts ADD COLUMN materialization_status text NOT NULL DEFAULT 'ready' CHECK(materialization_status IN ('preparing','ready'));
ALTER TABLE botsteam.personal_data_artifacts ADD CONSTRAINT export_exact_key_binding CHECK(object_key='personal-data/' || organization_id::text || '/' || id::text);
CREATE FUNCTION botsteam.protect_export_materialization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.object_key<>OLD.object_key OR NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.request_id<>OLD.request_id OR NEW.actor_id<>OLD.actor_id THEN RAISE EXCEPTION 'export_key_binding_immutable'; END IF;
 IF NEW.materialization_status<>OLD.materialization_status AND (OLD.materialization_status<>'preparing' OR NEW.materialization_status<>'ready' OR NEW.cleanup_status<>'active' OR NEW.consumed_at IS NOT NULL) THEN RAISE EXCEPTION 'export_materialization_unavailable'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER personal_data_materialization BEFORE UPDATE ON botsteam.personal_data_artifacts FOR EACH ROW EXECUTE FUNCTION botsteam.protect_export_materialization();
COMMIT;
