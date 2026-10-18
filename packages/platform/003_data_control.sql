CREATE TABLE botsteam.personal_data_artifacts (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),actor_id uuid NOT NULL,
 request_id uuid NOT NULL REFERENCES botsteam.platform_records(id),object_key text NOT NULL,sha256 text NOT NULL,
 byte_length integer NOT NULL CHECK(byte_length>0),token_hash text NOT NULL,expires_at timestamptz NOT NULL,
 consumed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,request_id)
);
ALTER TABLE botsteam.personal_data_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.personal_data_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY personal_data_tenant ON botsteam.personal_data_artifacts USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
REVOKE ALL ON botsteam.personal_data_artifacts FROM PUBLIC;
