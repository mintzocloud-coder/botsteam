BEGIN;
CREATE FUNCTION botsteam.guard_mutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'immutable identity'; END IF;
 IF TG_TABLE_NAME='memberships' THEN IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'immutable membership principal'; END IF; END IF;
 IF TG_TABLE_NAME='slots' THEN IF (NEW.provider IS DISTINCT FROM OLD.provider OR NEW.verified_seller_id IS DISTINCT FROM OLD.verified_seller_id OR NEW.marketplace_id IS DISTINCT FROM OLD.marketplace_id) THEN RAISE EXCEPTION 'immutable slot identity'; END IF; END IF;
 IF NEW.revision <> OLD.revision+1 THEN RAISE EXCEPTION 'revision must increment exactly once'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION botsteam.guard_last_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.role='owner' AND OLD.active AND (TG_OP='DELETE' OR NEW.role<>'owner' OR NOT NEW.active) THEN
  -- Serialize ownership transitions for the organization, including different owner rows.
  PERFORM id FROM botsteam.organizations WHERE id=OLD.organization_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM botsteam.memberships WHERE organization_id=OLD.organization_id AND id<>OLD.id AND role='owner' AND active) THEN RAISE EXCEPTION 'last active owner cannot be removed'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER membership_owner_guard BEFORE UPDATE OR DELETE ON botsteam.memberships FOR EACH ROW EXECUTE FUNCTION botsteam.guard_last_owner();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['organizations','memberships','slots','usage_accounts'] LOOP
  EXECUTE format('CREATE TRIGGER mutable_identity_guard BEFORE UPDATE ON botsteam.%I FOR EACH ROW EXECUTE FUNCTION botsteam.guard_mutable_record()',t);
 END LOOP;
END $$;
COMMIT;
