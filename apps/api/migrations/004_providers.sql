ALTER TABLE providers DROP CONSTRAINT providers_kind_check;
ALTER TABLE providers ADD CONSTRAINT providers_kind_check CHECK (kind IN ('openai','anthropic','gemini'));
ALTER TABLE providers
  ADD COLUMN settings jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN headers_ciphertext text;

ALTER TABLE usage_records
  ADD COLUMN ttft_ms integer,
  ADD COLUMN cached_tokens integer,
  ADD COLUMN reasoning_tokens integer,
  -- Estimated from prices the user entered; NULL when they did not.
  ADD COLUMN cost_usd double precision;
