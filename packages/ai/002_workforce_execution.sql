-- Apply after workforceMigration. Lease retries are safe only for read-only/draft handlers.
ALTER TABLE bt_workforce_delegations DROP CONSTRAINT bt_workforce_delegations_state_check;
ALTER TABLE bt_workforce_delegations ADD CONSTRAINT bt_workforce_delegations_state_check CHECK(state IN('proposed','running','waiting-provider','completed','failed'));
ALTER TABLE bt_workforce_delegations ADD COLUMN lease_token uuid,ADD COLUMN lease_until timestamptz,ADD COLUMN output jsonb,ADD COLUMN output_evidence_refs jsonb,ADD COLUMN failure_code text,ADD COLUMN completed_at timestamptz;
CREATE TABLE bt_workforce_usage(organization_id uuid NOT NULL,actor_id uuid NOT NULL,delegation_id uuid PRIMARY KEY REFERENCES bt_workforce_delegations(id),budget_spent integer NOT NULL CHECK(budget_spent>=0),created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE bt_workforce_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE bt_workforce_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_usage_tenant ON bt_workforce_usage USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
