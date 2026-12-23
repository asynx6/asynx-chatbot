import { existsSync } from "node:fs";
import path from "node:path";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { ZodError } from "zod";
import type { User } from "../../../packages/shared/src/index.js";
import type { Config } from "./config.js";
import type { Context } from "./context.js";
import { hashToken } from "./crypto.js";
import { migrate, openDb, type Db } from "./db.js";
import { AppError } from "./errors.js";
import { agentRoutes } from "./routes/agents.js";
import { authRoutes, sessionToken } from "./routes/auth.js";
import { conversationRoutes } from "./routes/conversations.js";
import { projectRoutes } from "./routes/projects.js";
import { providerRoutes } from "./routes/providers.js";
import { skillRoutes } from "./routes/skills.js";
import { workspaceRoutes } from "./routes/workspace.js";
import { createFetch, type SafeFetch } from "./ssrf.js";

export async function buildApp(config: Config, options: { db?: Db; logger?: boolean; web?: SafeFetch } = {}) {
  const db = options.db ?? (await openDb(config.databaseUrl, path.join(config.dataDir, "db")));
  await migrate(db);
  // Runs do not survive a restart.
  await db.query("UPDATE messages SET status = 'interrupted' WHERE status = 'streaming'");
  const ctx: Context = { config, db, fetcher: createFetch(config.allowPrivateProviderUrls),
    web: options.web ?? createFetch(false, "manual"), active: new Map(), terminals: new Map() };

  const app = Fastify({
    logger: options.logger ? { redact: ["req.headers.cookie", "req.headers.authorization"] } : false,
    bodyLimit: 512 * 1024,
    forceCloseConnections: true,
    // Only reverse proxies on loopback or private addresses are trusted to set X-Forwarded-For.
    trustProxy: config.trustProxy ? "loopback, uniquelocal" : false,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: 600,
    timeWindow: "1 minute",
    errorResponseBuilder: () => new AppError(429, "rate_limited"),
  });

  app.decorateRequest("user", null);
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "content-security-policy":
        `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${config.frameAncestors}`,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cross-origin-resource-policy": "same-origin",
    });
    if (!request.url.startsWith("/api/")) return;
    reply.header("cache-control", "no-store");

    if (request.method !== "GET" && request.method !== "HEAD") {
      // CSRF: the custom header forces a preflight cross-origin, and the Origin must be ours.
      const origin = request.headers.origin;
      const sameHost = origin && URL.canParse(origin) && new URL(origin).host === request.headers.host;
      if (request.headers["x-requested-with"] !== "asynxchat" || (origin && !sameHost && !config.allowedOrigins.includes(origin))) {
        throw new AppError(403, "csrf_rejected");
      }
    }
    const token = sessionToken(request, config);
    if (token) {
      const [user] = await db.query<User>(
        "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
        [hashToken(token)]);
      request.user = user ?? null;
    }
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof AppError) return reply.status(error.status).send({ code: error.code });
    if (error instanceof ZodError) return reply.status(400).send({ code: "invalid_input" });
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ code: error.statusCode === 413 ? "file_too_large" : "invalid_input" });
    }
    request.log.error(error);
    return reply.status(500).send({ code: "internal_error", requestId: request.id });
  });

  app.get("/api/health", async () => {
    await db.query("SELECT 1");
    return { status: "ok" };
  });
  await authRoutes(app, ctx);
  await providerRoutes(app, ctx);
  await conversationRoutes(app, ctx);
  await workspaceRoutes(app, ctx);
  await skillRoutes(app, ctx);
  await projectRoutes(app, ctx);
  await agentRoutes(app, ctx);

  app.get("/api/usage", async (request) => {
    if (!request.user) throw new AppError(401, "unauthorized");
    return db.query(
      `SELECT provider_name AS provider, model, count(*)::int AS requests, count(*) FILTER (WHERE failed)::int AS failures,
       sum(input_tokens)::int AS "inputTokens", sum(output_tokens)::int AS "outputTokens", avg(latency_ms)::int AS "averageLatencyMs",
       avg(ttft_ms)::int AS "averageFirstTokenMs", sum(cached_tokens)::int AS "cachedTokens",
       sum(reasoning_tokens)::int AS "reasoningTokens", sum(cost_usd) AS "estimatedCostUsd",
       count(cost_usd)::int AS "pricedRequests"
       FROM usage_records WHERE user_id = $1 GROUP BY provider_name, model ORDER BY requests DESC`, [request.user.id]);
  });

  const webRoot = path.resolve("dist/web");
  if (existsSync(webRoot)) await app.register(fastifyStatic, { root: webRoot });
  app.setNotFoundHandler((request, reply) => {
    if (request.method === "GET" && !request.url.startsWith("/api/") && existsSync(webRoot)) return reply.sendFile("index.html");
    return reply.status(404).send({ code: "not_found" });
  });

  app.addHook("preClose", async () => {
    for (const run of ctx.active.values()) run.abort.abort();
    for (const set of ctx.terminals.values()) for (const terminal of set) terminal.abort();
  });
  app.addHook("onClose", async () => {
    if (!options.db) await db.close();
  });
  return app;
}
