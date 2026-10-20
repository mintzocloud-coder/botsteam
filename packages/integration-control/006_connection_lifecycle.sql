ALTER TABLE botsteam.integration_connections ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION botsteam.bump_connection_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS connection_revision ON botsteam.integration_connections;
CREATE TRIGGER connection_revision BEFORE UPDATE ON botsteam.integration_connections FOR EACH ROW EXECUTE FUNCTION botsteam.bump_connection_revision();
CREATE TABLE IF NOT EXISTS botsteam.connection_health_evidence (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, connection_id uuid NOT NULL,
 connection_revision bigint NOT NULL, actor_id text NOT NULL, operation text NOT NULL,
 outcome text NOT NULL, evidence_level text NOT NULL, observed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE botsteam.connection_health_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.connection_health_evidence FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS health_tenant ON botsteam.connection_health_evidence;
CREATE POLICY health_tenant ON botsteam.connection_health_evidence USING (organization_id::text=current_setting('app.organization_id',true)) WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
CREATE OR REPLACE FUNCTION botsteam.immutable_health_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Health evidence is immutable'; END $$;
DROP TRIGGER IF EXISTS immutable_health_evidence ON botsteam.connection_health_evidence;
CREATE TRIGGER immutable_health_evidence BEFORE UPDATE OR DELETE ON botsteam.connection_health_evidence FOR EACH ROW EXECUTE FUNCTION botsteam.immutable_health_evidence();
