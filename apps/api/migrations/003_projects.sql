CREATE TABLE projects (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_user_idx ON projects(user_id);

ALTER TABLE conversations
  ADD COLUMN project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN shared_files boolean NOT NULL DEFAULT false,
  ADD COLUMN instructions text NOT NULL DEFAULT '',
  ADD COLUMN archived boolean NOT NULL DEFAULT false,
  ADD COLUMN parent_id uuid REFERENCES conversations(id) ON DELETE SET NULL;

ALTER TABLE messages
  ADD COLUMN pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN feedback smallint NOT NULL DEFAULT 0 CHECK (feedback BETWEEN -1 AND 1),
  ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]';

-- A checkpoint may only be compared with or restored into the directory it was taken from.
ALTER TABLE checkpoints ADD COLUMN workspace_id uuid;
UPDATE checkpoints SET workspace_id = conversation_id;
ALTER TABLE checkpoints ALTER COLUMN workspace_id SET NOT NULL;
