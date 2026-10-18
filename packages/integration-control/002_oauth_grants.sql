CREATE TABLE IF NOT EXISTS botsteam.oauth_grants (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, user_id text NOT NULL,
 client_id text NOT NULL, resource text NOT NULL, scopes jsonb NOT NULL,
 account_ids jsonb NOT NULL, tool_versions jsonb NOT NULL,
 expires_at timestamptz NOT NULL, revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE botsteam.oauth_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.oauth_grants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS oauth_grant_tenant ON botsteam.oauth_grants;
CREATE POLICY oauth_grant_tenant ON botsteam.oauth_grants USING (organization_id::text=current_setting('app.organization_id',true)) WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
