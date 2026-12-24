CREATE TABLE research_runs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question text NOT NULL,
  title text NOT NULL DEFAULT '',
  mode text NOT NULL CHECK (mode IN ('quick','deep','max')),
  status text NOT NULL CHECK (status IN ('running','done','failed','cancelled','interrupted')),
  answer_status text CHECK (answer_status IN ('full','partial','none')),
  plan text,
  report text,
  error text,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX research_runs_user_idx ON research_runs(user_id, created_at DESC);

CREATE TABLE research_sources (
  run_id uuid NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  n int NOT NULL,
  url text NOT NULL,
  title text NOT NULL DEFAULT '',
  domain text NOT NULL DEFAULT '',
  quality smallint,
  published text,
  content text NOT NULL DEFAULT '',
  PRIMARY KEY (run_id, n)
);

CREATE TABLE research_claims (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  source_n int NOT NULL,
  sub_question int NOT NULL DEFAULT 0,
  claim text NOT NULL,
  quote text NOT NULL,
  importance smallint NOT NULL DEFAULT 3,
  verified boolean NOT NULL DEFAULT false
);
CREATE INDEX research_claims_run_idx ON research_claims(run_id);

CREATE TABLE research_events (
  run_id uuid NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  seq int NOT NULL,
  event text NOT NULL,
  PRIMARY KEY (run_id, seq)
);
