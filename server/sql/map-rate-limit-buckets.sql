-- Development schema applied via the database tool. Replit's Publish flow
-- propagates the resulting schema diff to the managed production database.
-- Do not run this from server startup or the deployment build.
CREATE TABLE IF NOT EXISTS map_rate_limit_buckets (
  bucket_key text PRIMARY KEY,
  request_count integer NOT NULL,
  resets_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS map_rate_limit_buckets_resets_at_idx
  ON map_rate_limit_buckets (resets_at);