CREATE SCHEMA IF NOT EXISTS botsteam_gateway;
CREATE TABLE IF NOT EXISTS botsteam_gateway.effects (
 organization_id uuid NOT NULL,
 effect_key text NOT NULL CHECK(length(effect_key)>0),
 digest text NOT NULL CHECK(length(digest)=64),
 snapshot jsonb NOT NULL,
 canonical_bytes text NOT NULL,
 tool_version text NOT NULL,
 connector_version text NOT NULL,
 policy_version text NOT NULL,
 state text NOT NULL CHECK(state IN ('dispatching','unknown-effect','absence-proved','effect-recorded','verified-observed')),
 lease_token uuid NOT NULL,
 lease_until timestamptz NOT NULL,
 receipt jsonb,
 evidence_ref text,
 revision bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,effect_key)
);
ALTER TABLE botsteam_gateway.effects ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam_gateway.effects FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS effect_tenant ON botsteam_gateway.effects;
CREATE POLICY effect_tenant ON botsteam_gateway.effects USING(organization_id::text=current_setting('app.organization_id',true)) WITH CHECK(organization_id::text=current_setting('app.organization_id',true));
CREATE OR REPLACE FUNCTION botsteam_gateway.prevent_intent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.organization_id,NEW.effect_key,NEW.digest,NEW.snapshot,NEW.canonical_bytes,NEW.tool_version,NEW.connector_version,NEW.policy_version)
  IS DISTINCT FROM ROW(OLD.organization_id,OLD.effect_key,OLD.digest,OLD.snapshot,OLD.canonical_bytes,OLD.tool_version,OLD.connector_version,OLD.policy_version)
 THEN RAISE EXCEPTION 'immutable effect intent'; END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS frozen_effect_intent ON botsteam_gateway.effects;
CREATE TRIGGER frozen_effect_intent BEFORE UPDATE ON botsteam_gateway.effects FOR EACH ROW EXECUTE FUNCTION botsteam_gateway.prevent_intent_mutation();
