import type { Express } from "express";
import { createServer, type Server } from "http";
import { clerkMiddleware, getAuth } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { mapsApiKey } from "./devMessages";
import { createMapProxyHandler } from "./mapProxy";
import { getClerkProxyHost } from "./middlewares/clerkProxyMiddleware";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Lightweight capability check — tells the client whether the server has a
  // Maps API key configured, so the UI can show or hide the map overlay option.
  app.get("/api/map-available", (_req, res) => {
    res.json({ available: !!mapsApiKey() });
  });

  app.get(
    "/api/map-proxy",
    clerkMiddleware((req) => ({
      publishableKey: publishableKeyFromHost(
        getClerkProxyHost(req) ?? "",
        process.env.CLERK_PUBLISHABLE_KEY,
      ),
    })),
    createMapProxyHandler({ userId: (req) => getAuth(req).userId }),
  );

  return httpServer;
}
