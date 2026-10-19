BEGIN;
ALTER TABLE botsteam.personal_data_artifacts ADD COLUMN cleanup_status text NOT NULL DEFAULT 'active' CHECK(cleanup_status IN ('active','pending','deleted'));
ALTER TABLE botsteam.personal_data_artifacts ADD COLUMN revoked_at timestamptz;
ALTER TABLE botsteam.personal_data_artifacts ADD COLUMN deleted_at timestamptz;
ALTER TABLE botsteam.personal_data_artifacts ADD COLUMN cleanup_attempts integer NOT NULL DEFAULT 0 CHECK(cleanup_attempts>=0);
ALTER TABLE botsteam.personal_data_artifacts ADD CONSTRAINT export_cleanup_revoked CHECK(cleanup_status='active' OR (revoked_at IS NOT NULL AND consumed_at IS NOT NULL));
CREATE INDEX personal_data_expiration ON botsteam.personal_data_artifacts(organization_id,expires_at) WHERE cleanup_status<>'deleted';
CREATE FUNCTION botsteam.prevent_export_resurrection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.cleanup_status<>'active' AND (NEW.cleanup_status='active' OR NEW.consumed_at IS NULL OR NEW.revoked_at IS NULL OR NEW.object_key<>OLD.object_key OR NEW.organization_id<>OLD.organization_id OR NEW.id<>OLD.id OR NEW.token_hash<>OLD.token_hash) THEN
  RAISE EXCEPTION 'export_revocation_permanent';
 END IF;
 IF OLD.cleanup_status='deleted' AND NEW.cleanup_status<>'deleted' THEN RAISE EXCEPTION 'export_revocation_permanent'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER personal_data_no_resurrection BEFORE UPDATE ON botsteam.personal_data_artifacts FOR EACH ROW EXECUTE FUNCTION botsteam.prevent_export_resurrection();
COMMIT;
