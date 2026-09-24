import { Pool } from "pg";

// These counters live in PostgreSQL so autoscaled instances share the same quotas.
// One export fetches a single map image; leave room for retries and several exports.
export const ORIGIN_LIMIT = 120;
export const ACCOUNT_LIMIT = 40;
const WINDOW_SECONDS = 60;

let pool: Pool | undefined;
let nextCleanup = 0;

function database(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("Map request limiter requires DATABASE_URL");
  }
  return (pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 2000,
    query_timeout: 3000,
  }));
}

export interface LimitResult {
  allowed: boolean;
  retryAfter: number;
}

export async function consumeMapQuota(key: string, limit: number): Promise<LimitResult> {
  const db = database();
  const now = Date.now();
  if (now >= nextCleanup) {
    nextCleanup = now + 60 * 60 * 1000;
    // Expired buckets do not need to remain in storage indefinitely.
    void db.query("DELETE FROM map_rate_limit_buckets WHERE resets_at < now() - interval '1 day'")
      .catch(() => {
        console.error("[map-rate-limit] Expired-bucket cleanup failed");
        nextCleanup = Date.now() + 60 * 1000;
      });
  }

  const { rows } = await db.query<{ request_count: number; retry_after: number }>(
    `INSERT INTO map_rate_limit_buckets (bucket_key, request_count, resets_at)
     VALUES ($1, 1, now() + interval '1 minute')
     ON CONFLICT (bucket_key) DO UPDATE SET
       request_count = CASE
         WHEN map_rate_limit_buckets.resets_at <= now() THEN 1
         ELSE LEAST(map_rate_limit_buckets.request_count + 1, $2::integer + 1)
       END,
       resets_at = CASE
         WHEN map_rate_limit_buckets.resets_at <= now() THEN now() + interval '1 minute'
         ELSE map_rate_limit_buckets.resets_at
       END
     RETURNING request_count,
       GREATEST(1, CEIL(EXTRACT(EPOCH FROM (resets_at - now()))))::integer AS retry_after`,
    [key, limit],
  );
  return { allowed: rows[0].request_count <= limit, retryAfter: rows[0].retry_after };
}