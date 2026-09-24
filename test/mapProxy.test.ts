import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { Pool } from "pg";
import { createMapProxyHandler } from "../server/mapProxy";
import { consumeMapQuota } from "../server/mapRateLimit";

const query = "?center=37.5,-122.4&zoom=12&size=320x240&path=37.5,-122.4";
const image = new Uint8Array([137, 80, 78, 71, 1, 2]);

async function withServer(
  options: Parameters<typeof createMapProxyHandler>[0],
  check: (url: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.set("trust proxy", 1);
  app.get("/api/map-proxy", createMapProxyHandler(options));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await check(`http://127.0.0.1:${address.port}/api/map-proxy`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function mockMap(): Promise<Response> {
  return Promise.resolve(new Response(image, { headers: { "content-type": "image/png" } }));
}

describe("map proxy protections", () => {
  it("rejects guests before making a billable map request", async () => {
    let fetched = false;
    await withServer({
      userId: () => null,
      consume: async () => ({ allowed: true, retryAfter: 60 }),
      apiKey: () => "test-key",
      fetchMap: (async () => { fetched = true; return mockMap(); }) as typeof fetch,
    }, async (url) => {
      const result = await fetch(url + query);
      assert.equal(result.status, 401);
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.equal(fetched, false);
    });
  });

  it("serves a bounded private image to an authenticated user", async () => {
    const buckets: string[] = [];
    await withServer({
      userId: () => "user-1",
      consume: async (key) => { buckets.push(key); return { allowed: true, retryAfter: 60 }; },
      apiKey: () => "test-key",
      fetchMap: (async () => mockMap()) as typeof fetch,
    }, async (url) => {
      const result = await fetch(url + query);
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("content-type"), "image/png");
      assert.equal(result.headers.get("cache-control"), "private, max-age=3600");
      assert.deepEqual(new Uint8Array(await result.arrayBuffer()), image);
      assert.deepEqual(buckets, ["map:origin:127.0.0.1", "map:account:user-1"]);
    });
  });

  for (const bucket of ["origin", "account"]) {
    it(`returns 429 and Retry-After when the ${bucket} quota is exceeded`, async () => {
      let fetched = false;
      await withServer({
        userId: () => "user-1",
        consume: async (key) => ({ allowed: !key.startsWith(`map:${bucket}:`), retryAfter: 37 }),
        apiKey: () => "test-key",
        fetchMap: (async () => { fetched = true; return mockMap(); }) as typeof fetch,
      }, async (url) => {
        const result = await fetch(url + query);
        assert.equal(result.status, 429);
        assert.equal(result.headers.get("retry-after"), "37");
        assert.equal(fetched, false);
      });
    });
  }

  it("does not call Google for malformed requests or if quota storage fails", async () => {
    let calls = 0;
    await withServer({
      userId: () => "user-1",
      consume: async () => ({ allowed: true, retryAfter: 60 }),
      apiKey: () => "test-key",
      fetchMap: (async () => { calls++; return mockMap(); }) as typeof fetch,
    }, async (url) => {
      assert.equal((await fetch(url + "?center=1,2&zoom=12oops&size=320x240&path=1,2")).status, 400);
      assert.equal(calls, 0);
    });
    await withServer({
      userId: () => "user-1",
      consume: async () => { throw new Error("database unavailable"); },
      apiKey: () => "test-key",
      fetchMap: (async () => { calls++; return mockMap(); }) as typeof fetch,
    }, async (url) => {
      assert.equal((await fetch(url + query)).status, 503);
      assert.equal(calls, 0);
    });
  });

  it("rejects oversized images, invalid content types, upstream failures and timeouts", async () => {
    for (const [upstream, status] of [
      [new Response("error", { status: 500 }), 502],
      [new Response("not an image"), 502],
      [new Response(new Uint8Array(1024 * 1024 + 1), { headers: { "content-type": "image/png" } }), 502],
    ] as const) {
      await withServer({
        userId: () => "user-1",
        consume: async () => ({ allowed: true, retryAfter: 60 }),
        apiKey: () => "test-key",
        fetchMap: (async () => upstream) as typeof fetch,
      }, async (url) => {
        assert.equal((await fetch(url + query)).status, status);
      });
    }
    await withServer({
      userId: () => "user-1",
      consume: async () => ({ allowed: true, retryAfter: 60 }),
      apiKey: () => "test-key",
      fetchMap: (async () => { throw new DOMException("expired", "TimeoutError"); }) as typeof fetch,
    }, async (url) => {
      assert.equal((await fetch(url + query)).status, 504);
    });
  });
});

describe("shared map quota", () => {
  const key = `map:test:${randomUUID()}`;
  let pool: Pool;
  before(() => { pool = new Pool({ connectionString: process.env.DATABASE_URL }); });
  after(async () => {
    await pool.query("DELETE FROM map_rate_limit_buckets WHERE bucket_key = $1", [key]);
    await pool.end();
  });

  it("shares an atomic quota and recovers when its window expires", async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => consumeMapQuota(key, 3)));
    assert.equal(results.filter((result) => result.allowed).length, 3);
    assert.equal(results.filter((result) => !result.allowed).length, 1);
    assert.ok(results.every((result) => result.retryAfter >= 1));
    await pool.query("UPDATE map_rate_limit_buckets SET resets_at = now() - interval '1 second' WHERE bucket_key = $1", [key]);
    assert.equal((await consumeMapQuota(key, 3)).allowed, true);
  });
});