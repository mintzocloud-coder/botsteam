-- Durable scheduling intent. Apply after 002_workforce_execution.sql.
CREATE TABLE bt_workforce_dispatch_outbox(
 organization_id uuid NOT NULL,
 delegation_id uuid PRIMARY KEY REFERENCES bt_workforce_delegations(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz,
 UNIQUE(organization_id,delegation_id)
);
ALTER TABLE bt_workforce_dispatch_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE bt_workforce_dispatch_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_dispatch_tenant ON bt_workforce_dispatch_outbox
 USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
CREATE FUNCTION bt_enqueue_workforce_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='proposed' THEN
  INSERT INTO bt_workforce_dispatch_outbox(organization_id,delegation_id)
  VALUES(NEW.organization_id,NEW.id) ON CONFLICT(delegation_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workforce_dispatch_proposed AFTER INSERT ON bt_workforce_delegations
 FOR EACH ROW EXECUTE FUNCTION bt_enqueue_workforce_dispatch();
INSERT INTO bt_workforce_dispatch_outbox(organization_id,delegation_id)
 SELECT organization_id,id FROM bt_workforce_delegations WHERE state='proposed'
 ON CONFLICT(delegation_id) DO NOTHING;
