-- The web app owns its data model; the server stores one document per part of it.
CREATE TABLE user_state (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key IN ('settings','chats','workspace')),
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
