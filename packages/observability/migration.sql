BEGIN;
CREATE TABLE botsteam.telemetry_observations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),actor_id uuid,
 kind text NOT NULL CHECK(kind IN ('span','cost')),request_id uuid NOT NULL,task_id uuid,
 provider_id text,model_id text,status text NOT NULL CHECK(status IN ('ok','error','cancelled','blocked')),
 duration_ms bigint CHECK(duration_ms BETWEEN 0 AND 86400000),input_tokens bigint CHECK(input_tokens BETWEEN 0 AND 1000000000),
 output_tokens bigint CHECK(output_tokens BETWEEN 0 AND 1000000000),cost_minor bigint CHECK(cost_minor BETWEEN 0 AND 1000000000000),
 currency text CHECK(currency IN ('USD','INR')),estimated boolean NOT NULL,evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((cost_minor IS NULL)=(currency IS NULL)),CHECK(kind<>'cost' OR cost_minor IS NOT NULL),
 CHECK(jsonb_typeof(evidence_refs)='array' AND jsonb_array_length(evidence_refs)<=20)
);
CREATE INDEX telemetry_tenant_time ON botsteam.telemetry_observations(organization_id,created_at);
ALTER TABLE botsteam.telemetry_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE botsteam.telemetry_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON botsteam.telemetry_observations USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE TRIGGER immutable_telemetry BEFORE UPDATE OR DELETE ON botsteam.telemetry_observations FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation();
REVOKE ALL ON botsteam.telemetry_observations FROM PUBLIC;
COMMIT;
