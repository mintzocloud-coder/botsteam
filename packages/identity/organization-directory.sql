-- Operator-applied identity-service migration; never apply through application startup.
CREATE SCHEMA IF NOT EXISTS identity;
CREATE TABLE identity.organization_directory (
 user_id uuid NOT NULL REFERENCES identity."user"(id),
 idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 200),
 organization_id uuid NOT NULL UNIQUE,
 request_hash text NOT NULL,
 name text NOT NULL,
 timezone text NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','active')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,idempotency_key)
);
REVOKE ALL ON identity.organization_directory FROM PUBLIC;
-- Grant this table only to the dedicated identity directory service role.
