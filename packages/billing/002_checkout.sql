BEGIN;
CREATE TABLE botsteam.pricebook (
 id text PRIMARY KEY,version integer NOT NULL,product text NOT NULL,currency text NOT NULL CHECK(currency IN('USD','INR')),
 amount bigint NOT NULL CHECK(amount>=0),interval text NOT NULL CHECK(interval IN('month','once')),base_slots integer NOT NULL CHECK(base_slots>=0)
);
INSERT INTO botsteam.pricebook VALUES
 ('mcp-monthly-v1',1,'hosted-mcp','USD',900,'month',1),('slot-monthly-v1',1,'shared-slot','USD',500,'month',0),
 ('staff-business-v1',1,'ai-staff','INR',499900,'month',1),('staff-growth-v1',1,'ai-staff','INR',1499900,'month',1),('assisted-setup-v1',1,'setup','INR',999900,'once',0);
CREATE TRIGGER immutable_pricebook BEFORE UPDATE OR DELETE ON botsteam.pricebook FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
CREATE TABLE botsteam.checkout_quotes (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),snapshot jsonb NOT NULL,canonical_bytes text NOT NULL,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),signature text NOT NULL,expires_at timestamptz NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),UNIQUE(organization_id,id)
);
CREATE TABLE botsteam.checkout_receipts (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),quote_id uuid NOT NULL,
 processor_account text NOT NULL,external_receipt_id text NOT NULL,evidence_ref text NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 UNIQUE(organization_id,quote_id),UNIQUE(processor_account,external_receipt_id),FOREIGN KEY(organization_id,quote_id) REFERENCES botsteam.checkout_quotes(organization_id,id)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['checkout_quotes','checkout_receipts'] LOOP
 EXECUTE format('ALTER TABLE botsteam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE botsteam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON botsteam.%I USING(organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid) WITH CHECK(organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid)',t);
 EXECUTE format('CREATE TRIGGER immutable_record BEFORE UPDATE OR DELETE ON botsteam.%I FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation()',t);
 END LOOP; END $$;
REVOKE ALL ON botsteam.pricebook,botsteam.checkout_quotes,botsteam.checkout_receipts FROM PUBLIC;
COMMIT;
