ALTER TABLE botsteam.platform_records DROP CONSTRAINT platform_records_kind_check;
ALTER TABLE botsteam.platform_records ADD CONSTRAINT platform_records_kind_check CHECK(kind IN ('context','settings','notification','case','invite','owner_transfer','data_request','diagnostic_grant'));
CREATE TABLE botsteam.platform_search (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),
 kind text NOT NULL CHECK(kind IN ('task','product','thread')), label text NOT NULL,
 allowed_user_ids uuid[] NOT NULL, revision integer NOT NULL DEFAULT 1
);
ALTER TABLE botsteam.platform_search ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.platform_search FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.platform_search USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
REVOKE ALL ON botsteam.platform_search FROM PUBLIC;
