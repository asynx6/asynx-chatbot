ALTER TABLE users DROP CONSTRAINT users_theme_check;
ALTER TABLE users ADD CONSTRAINT users_theme_check CHECK (theme IN ('dark','light','system'));

CREATE TABLE agents (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  model text NOT NULL DEFAULT '',
  tools jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agents_user_idx ON agents(user_id);

ALTER TABLE conversations ADD COLUMN agent_id uuid REFERENCES agents(id) ON DELETE SET NULL;
