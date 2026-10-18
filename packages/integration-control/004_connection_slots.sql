-- Additive bridge: OAuth account_ids remain integration connection identifiers.
ALTER TABLE botsteam.integration_connections ADD CONSTRAINT integration_connection_tenant_id UNIQUE(organization_id,id);
CREATE TABLE botsteam.integration_connection_slots (
 organization_id uuid NOT NULL,
 connection_id uuid NOT NULL,
 slot_id uuid NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,connection_id),
 UNIQUE(organization_id,slot_id),
 FOREIGN KEY(organization_id,connection_id) REFERENCES botsteam.integration_connections(organization_id,id),
 FOREIGN KEY(organization_id,slot_id) REFERENCES botsteam.slots(organization_id,id)
);
ALTER TABLE botsteam.integration_connection_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.integration_connection_slots FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.integration_connection_slots USING (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_record BEFORE UPDATE OR DELETE ON botsteam.integration_connection_slots FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
REVOKE ALL ON botsteam.integration_connection_slots FROM PUBLIC;
