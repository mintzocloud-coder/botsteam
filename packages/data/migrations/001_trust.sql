-- Execute using a separate migration owner. Runtime must never own these tables.
BEGIN;
CREATE SCHEMA IF NOT EXISTS botsteam;
CREATE TABLE botsteam.organizations (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL UNIQUE CHECK(id=organization_id),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE TABLE botsteam.memberships (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id),
 user_id uuid NOT NULL, role text NOT NULL CHECK(role IN('owner','admin','member','billing','viewer')),
 active boolean NOT NULL DEFAULT true, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 UNIQUE(organization_id,id), UNIQUE(organization_id,user_id)
);
CREATE TABLE botsteam.slots (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), provider text NOT NULL,
 verified_seller_id text NOT NULL, marketplace_id text NOT NULL, assigned boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 UNIQUE(organization_id,id), UNIQUE(organization_id,provider,verified_seller_id,marketplace_id)
);
CREATE TABLE botsteam.intents (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), slot_id uuid NOT NULL,
 logical_effect_key text NOT NULL, snapshot jsonb NOT NULL, canonical_bytes text NOT NULL, digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 UNIQUE(organization_id,id), UNIQUE(organization_id,logical_effect_key), FOREIGN KEY(organization_id,slot_id) REFERENCES botsteam.slots(organization_id,id)
);
CREATE TABLE botsteam.approvals (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), intent_id uuid NOT NULL,
 approver_id uuid NOT NULL, nonce text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 FOREIGN KEY(organization_id,intent_id) REFERENCES botsteam.intents(organization_id,id), UNIQUE(organization_id,id)
);
CREATE TABLE botsteam.approval_consumptions (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), approval_id uuid NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 FOREIGN KEY(organization_id,approval_id) REFERENCES botsteam.approvals(organization_id,id), UNIQUE(organization_id,approval_id)
);
CREATE TABLE botsteam.usage_accounts (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), component text NOT NULL,
 capacity bigint NOT NULL CHECK(capacity>=0), spent bigint NOT NULL DEFAULT 0 CHECK(spent>=0), reserved bigint NOT NULL DEFAULT 0 CHECK(reserved>=0),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK(spent+reserved<=capacity), UNIQUE(organization_id,id), UNIQUE(organization_id,component)
);
CREATE TABLE botsteam.usage_events (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), account_id uuid NOT NULL,
 reservation_key text NOT NULL, kind text NOT NULL CHECK(kind IN('reserve','settle','release','correction')), amount bigint NOT NULL CHECK(amount>=0),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision=1),
 FOREIGN KEY(organization_id,account_id) REFERENCES botsteam.usage_accounts(organization_id,id), UNIQUE(organization_id,account_id,reservation_key,kind)
);
CREATE TABLE botsteam.outbox (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES botsteam.organizations(id), event_type text NOT NULL, payload jsonb NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1 CHECK(revision=1)
);
CREATE FUNCTION botsteam.reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable record'; END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['organizations','memberships','slots','intents','approvals','approval_consumptions','usage_accounts','usage_events','outbox'] LOOP
  EXECUTE format('ALTER TABLE botsteam.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE botsteam.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_isolation ON botsteam.%I USING (organization_id = nullif(current_setting(''app.organization_id'',true),'''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''app.organization_id'',true),'''')::uuid)',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['intents','approvals','approval_consumptions','usage_events','outbox'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_record BEFORE UPDATE OR DELETE ON botsteam.%I FOR EACH ROW EXECUTE FUNCTION botsteam.reject_mutation()',t);
 END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA botsteam FROM PUBLIC;
COMMIT;
-- Runtime role provisioning and least-privilege GRANTs are intentionally separate.
-- Atomic reservation: UPDATE usage_accounts SET reserved=reserved+$amount,revision=revision+1
-- WHERE organization_id=$org AND id=$account AND capacity-spent-reserved >= $amount;
-- Insert unique reserve event in the SAME transaction; require exactly one updated row.
