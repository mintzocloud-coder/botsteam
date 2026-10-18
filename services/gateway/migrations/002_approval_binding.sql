ALTER TABLE botsteam_gateway.effects ADD COLUMN IF NOT EXISTS approval_id uuid;
CREATE OR REPLACE FUNCTION botsteam_gateway.prevent_intent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.organization_id,NEW.effect_key,NEW.digest,NEW.snapshot,NEW.canonical_bytes,NEW.tool_version,NEW.connector_version,NEW.policy_version,NEW.approval_id)
  IS DISTINCT FROM ROW(OLD.organization_id,OLD.effect_key,OLD.digest,OLD.snapshot,OLD.canonical_bytes,OLD.tool_version,OLD.connector_version,OLD.policy_version,OLD.approval_id)
 THEN RAISE EXCEPTION 'immutable effect intent'; END IF;
 RETURN NEW;
END;
$$;
