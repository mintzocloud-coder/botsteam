CREATE SCHEMA IF NOT EXISTS botsteam_admin;
CREATE TABLE botsteam_admin.ai_quality_evaluations (
 id uuid PRIMARY KEY, request_id uuid NOT NULL, verifier_id text NOT NULL,
 target_kind text NOT NULL CHECK(target_kind IN ('provider','model','template','tool')),
 target_id text NOT NULL, target_version text NOT NULL, release_id text NOT NULL, release_digest text NOT NULL CHECK(release_digest ~ '^[a-f0-9]{64}$'),
 mode text NOT NULL CHECK(mode IN ('offline','online')), environment text NOT NULL, evidence_level text NOT NULL CHECK(evidence_level IN ('fixture-passed','sandbox-passed','authorized-production-passed','failed')),
 spec_revision text NOT NULL CHECK(spec_revision='1.1.1'), provenance_id text NOT NULL, proof_digest text NOT NULL CHECK(proof_digest ~ '^[a-f0-9]{64}$'),
 cases jsonb NOT NULL, evidence_refs jsonb NOT NULL, module_ids jsonb NOT NULL, scenario_ids jsonb NOT NULL,
 quality_score_bps integer NOT NULL CHECK(quality_score_bps BETWEEN 0 AND 10000), safety_passed boolean NOT NULL, verdict text NOT NULL CHECK(verdict IN ('passed','failed')),
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[a-f0-9]{64}$'), observed_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(verifier_id,request_id),CHECK(expires_at>observed_at)
);
CREATE OR REPLACE FUNCTION botsteam_admin.immutable_quality_evaluation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Quality evaluations are immutable'; END $$;
CREATE TRIGGER immutable_quality_evaluation BEFORE UPDATE OR DELETE ON botsteam_admin.ai_quality_evaluations FOR EACH ROW EXECUTE FUNCTION botsteam_admin.immutable_quality_evaluation();
CREATE TRIGGER immutable_quality_evaluation_truncate BEFORE TRUNCATE ON botsteam_admin.ai_quality_evaluations FOR EACH STATEMENT EXECUTE FUNCTION botsteam_admin.immutable_quality_evaluation();
