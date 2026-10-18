BEGIN;
CREATE TABLE botsteam.invoices (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), subscription_id uuid NOT NULL,
 processor_account text NOT NULL,external_invoice_id text NOT NULL,currency text NOT NULL CHECK(currency IN ('USD','INR')),
 amount bigint NOT NULL CHECK(amount>=0),state text NOT NULL CHECK(state IN ('open','paid','payment-failed','void')),
 processor_sequence bigint NOT NULL CHECK(processor_sequence>0),observed_at timestamptz NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(organization_id,id),UNIQUE(processor_account,external_invoice_id),FOREIGN KEY(organization_id,subscription_id) REFERENCES botsteam.subscriptions(organization_id,id)
);
CREATE TABLE botsteam.invoice_events (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,invoice_id uuid NOT NULL,processor_account text NOT NULL,external_event_id text NOT NULL,
 processor_sequence bigint NOT NULL CHECK(processor_sequence>0),event_kind text NOT NULL CHECK(event_kind IN ('open','paid','payment-failed','void')),
 disposition text NOT NULL CHECK(disposition IN ('applied','stale')),currency text NOT NULL,amount bigint NOT NULL CHECK(amount>=0),observed_at timestamptz NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 UNIQUE(processor_account,external_event_id),FOREIGN KEY(organization_id,invoice_id) REFERENCES botsteam.invoices(organization_id,id)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['invoices','invoice_events'] LOOP
 EXECUTE format('ALTER TABLE botsteam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE botsteam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON botsteam.%I USING(organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid) WITH CHECK(organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid)',t);
 END LOOP; END $$;
CREATE TRIGGER immutable_invoice_event BEFORE UPDATE OR DELETE ON botsteam.invoice_events FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
CREATE FUNCTION botsteam.guard_invoice_contract() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.subscription_id IS DISTINCT FROM OLD.subscription_id OR NEW.processor_account IS DISTINCT FROM OLD.processor_account OR NEW.external_invoice_id IS DISTINCT FROM OLD.external_invoice_id OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.amount IS DISTINCT FROM OLD.amount THEN RAISE EXCEPTION 'immutable invoice contract'; END IF;
 IF NEW.processor_sequence<=OLD.processor_sequence THEN RAISE EXCEPTION 'invoice sequence must advance'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_contract BEFORE UPDATE ON botsteam.invoices FOR EACH ROW EXECUTE FUNCTION botsteam.guard_invoice_contract();
CREATE TRIGGER invoice_identity BEFORE UPDATE ON botsteam.invoices FOR EACH ROW EXECUTE FUNCTION botsteam.guard_mutable_record();
REVOKE ALL ON botsteam.invoices,botsteam.invoice_events FROM PUBLIC;
COMMIT;
