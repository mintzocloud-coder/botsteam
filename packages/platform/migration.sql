CREATE TABLE botsteam.platform_records (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),
 kind text NOT NULL CHECK(kind IN ('context','settings','notification','case','invite')),
 body jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), UNIQUE(organization_id,kind,id)
);
CREATE UNIQUE INDEX platform_singleton ON botsteam.platform_records(organization_id,kind) WHERE kind IN ('context','settings');
CREATE TABLE botsteam.platform_audit (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), actor_id uuid NOT NULL,
 action text NOT NULL, resource_id uuid NOT NULL, revision integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE botsteam.platform_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.platform_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.platform_records USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE botsteam.platform_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.platform_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.platform_audit USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_record BEFORE UPDATE OR DELETE ON botsteam.platform_audit FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
REVOKE ALL ON botsteam.platform_records,botsteam.platform_audit FROM PUBLIC;
