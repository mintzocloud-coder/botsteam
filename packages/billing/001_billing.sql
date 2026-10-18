BEGIN;
CREATE TABLE botsteam.subscriptions (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),
 price_id text NOT NULL,quantity integer NOT NULL DEFAULT 1 CHECK(quantity>0),processor_account text NOT NULL,external_subscription_id text NOT NULL,
 state text NOT NULL CHECK(state IN('pending','active','grace','suspended','cancelled')),processor_sequence bigint NOT NULL DEFAULT 0,
 period_end timestamptz,grace_until timestamptz,pending_price_id text,retained_slot_ids jsonb,pending_effective_at timestamptz,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(organization_id,id),UNIQUE(processor_account,external_subscription_id)
);
CREATE TABLE botsteam.billing_events (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),subscription_id uuid NOT NULL,
 processor_account text NOT NULL,external_event_id text NOT NULL,processor_sequence bigint NOT NULL,event_kind text NOT NULL,
 disposition text NOT NULL CHECK(disposition IN('applied','stale')),created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revision bigint NOT NULL DEFAULT 1,
 UNIQUE(processor_account,external_event_id),FOREIGN KEY(organization_id,subscription_id) REFERENCES botsteam.subscriptions(organization_id,id)
);
ALTER TABLE botsteam.subscriptions ENABLE ROW LEVEL SECURITY;ALTER TABLE botsteam.subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE botsteam.billing_events ENABLE ROW LEVEL SECURITY;ALTER TABLE botsteam.billing_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.subscriptions USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY tenant_isolation ON botsteam.billing_events USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_billing_event BEFORE UPDATE OR DELETE ON botsteam.billing_events FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
CREATE TRIGGER immutable_subscription_identity BEFORE UPDATE ON botsteam.subscriptions FOR EACH ROW EXECUTE FUNCTION botsteam.guard_mutable_record();
REVOKE ALL ON botsteam.subscriptions,botsteam.billing_events FROM PUBLIC;
COMMIT;
