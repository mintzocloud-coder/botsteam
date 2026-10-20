CREATE TABLE botsteam.billing_change_requests (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),subscription_id uuid NOT NULL,
 actor_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('cancellation','downgrade')),request_digest text NOT NULL CHECK(request_digest ~ '^[a-f0-9]{64}$'),
 subscription_revision bigint NOT NULL CHECK(subscription_revision>0),snapshot jsonb NOT NULL,
 state text NOT NULL DEFAULT 'awaiting-review' CHECK(state='awaiting-review'),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),FOREIGN KEY(organization_id,subscription_id) REFERENCES botsteam.subscriptions(organization_id,id)
);
ALTER TABLE botsteam.billing_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.billing_change_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_change_request_tenant ON botsteam.billing_change_requests USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_billing_change_request BEFORE UPDATE OR DELETE ON botsteam.billing_change_requests FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
REVOKE ALL ON botsteam.billing_change_requests FROM PUBLIC;
