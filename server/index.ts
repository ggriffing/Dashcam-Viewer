import express, { type Request, Response, NextFunction } from "express";
import path from "node:path";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { reportListenError } from "./portInUse";
import { formatMapsEnvMessage, loadProjectEnv } from "./devMessages";
import { log } from "./log";
import { CLERK_PROXY_PATH, clerkProxyMiddleware } from "./middlewares/clerkProxyMiddleware";

loadProjectEnv(path.resolve(process.cwd(), ".env"));

const app = express();
// The deployment sits behind one trusted Replit proxy. Do not trust arbitrary
// client-supplied X-Forwarded-For hops when applying origin-based map quotas.
app.set("trust proxy", 1);
const httpServer = createServer(app);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const host = "0.0.0.0";
  const port = parseInt(process.env.PORT || "5000", 10);
  // Registered before listen so EADDRINUSE is a message, not an unhandled error.
  httpServer.on("error", (err: NodeJS.ErrnoException) => {
    void reportListenError(err, { port, host }).finally(() => {
      process.exit(1);
    });
  });
  httpServer.listen(
    {
      port,
      host,
    },
    () => {
      log(`serving on port ${port}`);
      const mapsMessage = formatMapsEnvMessage();
      if (mapsMessage) log(mapsMessage);
    },
  );
})();
