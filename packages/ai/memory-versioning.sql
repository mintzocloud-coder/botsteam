-- Additive migration: existing unversioned memories remain excluded from worker retrieval until corrected.
ALTER TABLE bt_workspace_memory ADD COLUMN source_versions jsonb NOT NULL DEFAULT '[]';
ALTER TABLE bt_workspace_memory ADD UNIQUE(organization_id,actor_id,id);
CREATE TABLE bt_workspace_memory_history(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,memory_id uuid NOT NULL,memory_revision integer NOT NULL,content text NOT NULL,sources jsonb NOT NULL,source_versions jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,actor_id,memory_id,memory_revision),FOREIGN KEY(organization_id,actor_id,memory_id) REFERENCES bt_workspace_memory(organization_id,actor_id,id) ON DELETE CASCADE);
ALTER TABLE bt_workspace_memory_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bt_workspace_memory_history FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_memory_history_scope ON bt_workspace_memory_history USING(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid AND actor_id=nullif(current_setting('app.actor_id',true),'')::uuid) WITH CHECK(organization_id=nullif(current_setting('app.organization_id',true),'')::uuid AND actor_id=nullif(current_setting('app.actor_id',true),'')::uuid);
