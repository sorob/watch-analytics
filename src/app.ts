/**
 * Express application setup.
 *
 * Configures middleware, mounts routes, and provides a global error handler.
 * Exported as the default so both index.ts (production) and test files can import it.
 */
import express from "express";
import type { Request, Response, NextFunction } from "express";
import routes from "./routes";

const app = express();

// Cap request body at 10kb — player events are small JSON payloads.
// Prevents memory abuse from oversized bodies during traffic spikes.
app.use(express.json({ limit: "10kb" }));

// Health check — used by load balancers and uptime monitors.
// Returns uptime so operators can tell if a process was recently restarted.
app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

// All business endpoints live under /api
app.use("/api", routes);

// Global error handler — must have 4 parameters for Express to recognize it.
// Primarily catches SyntaxError from express.json() when clients send malformed JSON.
// The "type" property is added by the body-parser but isn't in the Error typedef,
// so we access it via bracket notation to satisfy strict TypeScript.
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if ("type" in err && (err as unknown as Record<string, unknown>).type === "entity.parse.failed") {
    res.status(400).json({ error: "Malformed JSON in request body" });
    return;
  }
  res.status(500).json({ error: "Internal server error" });
});

export default app;
