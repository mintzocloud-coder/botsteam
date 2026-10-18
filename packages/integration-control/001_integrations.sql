CREATE SCHEMA IF NOT EXISTS botsteam;
CREATE TABLE IF NOT EXISTS botsteam.integration_connections (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, integration_id text NOT NULL,
 region text NOT NULL, seller_id text, marketplace_id text, state text NOT NULL,
 auth_state_hash text, auth_expires_at timestamptz, evidence jsonb NOT NULL DEFAULT '{}',
 created_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,integration_id,seller_id,marketplace_id)
);
CREATE TABLE IF NOT EXISTS botsteam.integration_clients (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text NOT NULL, token_hash text NOT NULL,
 scopes jsonb NOT NULL, account_ids jsonb NOT NULL, tool_versions jsonb NOT NULL,
 expires_at timestamptz NOT NULL, revoked_at timestamptz, created_by text NOT NULL
);
CREATE TABLE IF NOT EXISTS botsteam.integration_activity (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, actor_id text NOT NULL,
 action text NOT NULL, subject_id uuid, evidence jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE botsteam.integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_clients FORCE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_activity FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS integration_tenant ON botsteam.integration_connections;
CREATE POLICY integration_tenant ON botsteam.integration_connections USING (organization_id::text=current_setting('app.organization_id',true)) WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
DROP POLICY IF EXISTS integration_tenant ON botsteam.integration_clients;
CREATE POLICY integration_tenant ON botsteam.integration_clients USING (organization_id::text=current_setting('app.organization_id',true)) WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
DROP POLICY IF EXISTS integration_tenant ON botsteam.integration_activity;
CREATE POLICY integration_tenant ON botsteam.integration_activity USING (organization_id::text=current_setting('app.organization_id',true)) WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
