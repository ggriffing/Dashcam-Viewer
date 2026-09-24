import type { Request, RequestHandler } from "express";
import type { LimitResult } from "./mapRateLimit";
import { ACCOUNT_LIMIT, ORIGIN_LIMIT, consumeMapQuota } from "./mapRateLimit";
import { mapsApiKey } from "./devMessages";

const MAX_IMAGE_BYTES = 1024 * 1024;
const MAP_TIMEOUT_MS = 8000;

type Dependencies = {
  userId: (req: Request) => string | null;
  consume?: (key: string, limit: number) => Promise<LimitResult>;
  apiKey?: () => string | undefined;
  fetchMap?: typeof fetch;
};

function limited(res: import("express").Response, retryAfter: number): void {
  res.set("Retry-After", String(retryAfter));
  res.status(429).json({ error: "Too many map requests. Please try again shortly." });
}

async function imageBytes(response: Response, maxBytes: number): Promise<Buffer> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    throw new Error("Map image is too large");
  }
  if (!response.body) throw new Error("Map image is empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("Map image is too large");
      chunks.push(value);
    }
  } finally {
    if (length > maxBytes) void reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks, length);
}

export function createMapProxyHandler({
  userId,
  consume = consumeMapQuota,
  apiKey = mapsApiKey,
  fetchMap = fetch,
}: Dependencies): RequestHandler {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      // Use Express's trusted-proxy resolution, never a raw caller-supplied header.
      const origin = req.ip || req.socket.remoteAddress || "unknown";
      const originQuota = await consume(`map:origin:${origin}`, ORIGIN_LIMIT);
      if (!originQuota.allowed) return limited(res, originQuota.retryAfter);

      const account = userId(req);
      if (!account) {
        res.status(401).json({ error: "Sign in to load map images." });
        return;
      }
      const accountQuota = await consume(`map:account:${account}`, ACCOUNT_LIMIT);
      if (!accountQuota.allowed) return limited(res, accountQuota.retryAfter);
    } catch {
      res.status(503).json({ error: "Map service temporarily unavailable." });
      return;
    }

    const key = apiKey();
    if (!key) {
      res.status(503).json({ error: "Map service unavailable." });
      return;
    }
    const { center, zoom, path, size } = req.query as Record<string, unknown>;
    if (typeof center !== "string" || !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(center) ||
        typeof zoom !== "string" || !/^(?:[1-9]|1\d|20)$/.test(zoom) ||
        typeof path !== "string" || !path || path.length > 8192 ||
        typeof size !== "string" || !/^\d+x\d+$/.test(size)) {
      res.status(400).json({ error: "Invalid map parameters." });
      return;
    }
    const [w, h] = size.split("x").map(Number);
    if (w < 1 || w > 640 || h < 1 || h > 640) {
      res.status(400).json({ error: "Invalid map size." });
      return;
    }

    const url = new URL("https://maps.googleapis.com/maps/api/staticmap");
    url.searchParams.set("center", center);
    url.searchParams.set("zoom", zoom);
    url.searchParams.set("size", size);
    url.searchParams.set("maptype", "roadmap");
    url.searchParams.set("path", path);
    url.searchParams.set("key", key);

    try {
      const upstream = await fetchMap(url.toString(), { signal: AbortSignal.timeout(MAP_TIMEOUT_MS) });
      if (!upstream.ok) {
        res.status(502).json({ error: "Map service request failed." });
        return;
      }
      const contentType = upstream.headers.get("content-type")?.split(";")[0].trim();
      if (!contentType || !["image/png", "image/jpeg", "image/webp"].includes(contentType)) {
        await upstream.body?.cancel();
        res.status(502).json({ error: "Map service returned an invalid image." });
        return;
      }
      const bytes = await imageBytes(upstream, MAX_IMAGE_BYTES);
      res.set("Content-Type", contentType);
      res.set("Cache-Control", "private, max-age=3600");
      res.send(bytes);
    } catch (error) {
      // Do not log the URL: it contains the Maps key.
      res.status(error instanceof Error && error.name === "TimeoutError" ? 504 : 502)
        .json({ error: "Map service request failed." });
    }
  };
}