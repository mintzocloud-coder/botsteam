BEGIN;
CREATE TABLE botsteam.mcp_read_windows (
 organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),window_start timestamptz NOT NULL,window_seconds integer NOT NULL CHECK(window_seconds BETWEEN 1 AND 2678400),
 reserved_calls integer NOT NULL CHECK(reserved_calls>0),PRIMARY KEY(organization_id,window_start,window_seconds)
);
CREATE TABLE botsteam.mcp_read_invocations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),actor_id uuid NOT NULL,slot_id uuid NOT NULL,
 tool_id text NOT NULL,tool_version text NOT NULL,policy_version text NOT NULL,window_start timestamptz NOT NULL,window_seconds integer NOT NULL,
 reserved_at timestamptz NOT NULL,UNIQUE(organization_id,id),FOREIGN KEY(organization_id,slot_id) REFERENCES botsteam.slots(organization_id,id),
 FOREIGN KEY(organization_id,window_start,window_seconds) REFERENCES botsteam.mcp_read_windows(organization_id,window_start,window_seconds)
);
CREATE INDEX mcp_read_rolling_usage ON botsteam.mcp_read_invocations(organization_id,reserved_at);
CREATE TABLE botsteam.mcp_read_outcomes (
 invocation_id uuid PRIMARY KEY,organization_id uuid NOT NULL,status text NOT NULL CHECK(status IN ('observed','failed','timeout','cancelled')),
 duration_ms bigint CHECK(duration_ms BETWEEN 0 AND 86400000),finished_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,invocation_id) REFERENCES botsteam.mcp_read_invocations(organization_id,id)
);
ALTER TABLE botsteam.mcp_read_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.mcp_read_windows FORCE ROW LEVEL SECURITY;
ALTER TABLE botsteam.mcp_read_invocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.mcp_read_invocations FORCE ROW LEVEL SECURITY;
ALTER TABLE botsteam.mcp_read_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.mcp_read_outcomes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.mcp_read_windows USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY tenant_isolation ON botsteam.mcp_read_invocations USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY tenant_isolation ON botsteam.mcp_read_outcomes USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_read_invocation BEFORE UPDATE OR DELETE ON botsteam.mcp_read_invocations FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
CREATE TRIGGER immutable_read_outcome BEFORE UPDATE OR DELETE ON botsteam.mcp_read_outcomes FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
REVOKE ALL ON botsteam.mcp_read_windows,botsteam.mcp_read_invocations,botsteam.mcp_read_outcomes FROM PUBLIC;
COMMIT;
