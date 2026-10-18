CREATE SCHEMA IF NOT EXISTS identity;
CREATE TABLE IF NOT EXISTS identity."user" (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,email text NOT NULL UNIQUE,email_verified boolean NOT NULL DEFAULT false,image text,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS identity.session (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),expires_at timestamptz NOT NULL,token text NOT NULL UNIQUE,user_id uuid NOT NULL REFERENCES identity."user"(id) ON DELETE CASCADE,ip_address text,user_agent text,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS identity.account (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id text NOT NULL,provider_id text NOT NULL,user_id uuid NOT NULL REFERENCES identity."user"(id) ON DELETE CASCADE,access_token text,refresh_token text,id_token text,access_token_expires_at timestamptz,refresh_token_expires_at timestamptz,scope text,password text,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,UNIQUE(provider_id,account_id));
CREATE TABLE IF NOT EXISTS identity.verification (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identifier text NOT NULL,value text NOT NULL,expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS session_user_idx ON identity.session(user_id);
CREATE INDEX IF NOT EXISTS account_user_idx ON identity.account(user_id);
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA identity FROM PUBLIC;

-- Official Better Auth two-factor plugin storage; secrets/codes are encrypted by the plugin.
ALTER TABLE identity."user" ADD COLUMN IF NOT EXISTS two_factor_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS identity.two_factor (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),secret text NOT NULL,backup_codes text NOT NULL,
 user_id uuid NOT NULL REFERENCES identity."user"(id) ON DELETE CASCADE,
 verified boolean NOT NULL DEFAULT true,failed_verification_count integer NOT NULL DEFAULT 0,locked_until timestamptz
);
CREATE INDEX IF NOT EXISTS two_factor_user_idx ON identity.two_factor(user_id);
CREATE INDEX IF NOT EXISTS two_factor_secret_idx ON identity.two_factor(secret);
