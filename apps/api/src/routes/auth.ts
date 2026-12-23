import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { credentialsSchema, settingsSchema, type Settings, type User } from "../../../../packages/shared/src/index.js";
import { audit, checkpointDir, requireUser, workspaceDir, type Context } from "../context.js";
import { hashPassword, hashToken, newToken, verifyPassword } from "../crypto.js";
import { AppError } from "../errors.js";

export const SESSION_COOKIE = "asx_session";
const SESSION_DAYS = 14;

/** The cookie, or the `x-session-token` header when `SESSION_HEADER` is enabled. */
export function sessionToken(request: FastifyRequest, config: { sessionHeader: boolean }): string | undefined {
  const header = request.headers["x-session-token"];
  return request.cookies[SESSION_COOKIE] ?? (config.sessionHeader && typeof header === "string" ? header : undefined);
}

export async function authRoutes(app: FastifyInstance, ctx: Context) {
  const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };
  const dummyHash = await hashPassword(newToken());
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: ctx.config.cookieSameSite,
    secure: ctx.config.cookieSecure,
    // CHIPS: required when the app is embedded cross-site (COOKIE_SAMESITE=none).
    partitioned: ctx.config.cookieSameSite === "none",
  };

  const startSession = async (reply: FastifyReply, userId: string) => {
    const token = newToken();
    await ctx.db.query("DELETE FROM sessions WHERE expires_at < now()");
    await ctx.db.query(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
      [hashToken(token), userId, SESSION_DAYS]);
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400 });
    return ctx.config.sessionHeader ? { sessionToken: token } : {};
  };

  app.post("/api/auth/register", limited, async (request, reply) => {
    if (!ctx.config.allowRegistration) throw new AppError(403, "registration_disabled");
    const { email, password } = credentialsSchema.parse(request.body);
    const id = randomUUID();
    const rows = await ctx.db.query(
      "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id",
      [id, email, await hashPassword(password)]);
    if (!rows.length) throw new AppError(409, "email_taken");
    const session = await startSession(reply, id);
    await audit(ctx, id, "auth.register");
    return { id, email, ...session } satisfies User;
  });

  app.post("/api/auth/login", limited, async (request, reply) => {
    const { email, password } = z.object({ email: z.string().max(254), password: z.string().max(200) }).parse(request.body);
    const [user] = await ctx.db.query<{ id: string; email: string; password_hash: string }>(
      "SELECT id, email, password_hash FROM users WHERE email = $1", [email.toLowerCase()]);
    // Always run scrypt so response time does not reveal whether the account exists.
    const valid = await verifyPassword(password, user?.password_hash ?? dummyHash);
    if (!user || !valid) throw new AppError(401, "invalid_credentials");
    const session = await startSession(reply, user.id);
    await audit(ctx, user.id, "auth.login");
    return { id: user.id, email: user.email, ...session } satisfies User;
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = sessionToken(request, ctx.config);
    if (token) await ctx.db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return { ok: true };
  });

  app.post("/api/auth/logout-all", async (request, reply) => {
    const user = requireUser(request);
    await ctx.db.query("DELETE FROM sessions WHERE user_id = $1", [user.id]);
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return { ok: true };
  });

  app.get("/api/me", async (request) => {
    const user = requireUser(request);
    const [settings] = await ctx.db.query<Settings>(
      "SELECT language, theme, instructions FROM users WHERE id = $1", [user.id]);
    return { user, settings: settings!, webSearch: Boolean(ctx.config.tavilyApiKey) };
  });

  app.patch("/api/settings", async (request) => {
    const user = requireUser(request);
    const input = settingsSchema.parse(request.body);
    const [settings] = await ctx.db.query<Settings>(
      `UPDATE users SET language = COALESCE($2, language), theme = COALESCE($3, theme),
       instructions = COALESCE($4, instructions) WHERE id = $1 RETURNING language, theme, instructions`,
      [user.id, input.language ?? null, input.theme ?? null, input.instructions ?? null]);
    return settings;
  });

  app.delete("/api/account", limited, async (request, reply) => {
    const user = requireUser(request);
    const { password } = z.object({ password: z.string().max(200) }).parse(request.body);
    const [row] = await ctx.db.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [user.id]);
    if (!(await verifyPassword(password, row!.password_hash))) throw new AppError(403, "invalid_credentials");
    const conversations = await ctx.db.query<{ id: string }>("SELECT id FROM conversations WHERE user_id = $1", [user.id]);
    if (conversations.some((c) => ctx.active.has(c.id))) throw new AppError(409, "conversation_busy");
    const checkpoints = await ctx.db.query<{ id: string }>(
      "SELECT c.id FROM checkpoints c JOIN conversations v ON v.id = c.conversation_id WHERE v.user_id = $1", [user.id]);
    const projects = await ctx.db.query<{ id: string }>("SELECT id FROM projects WHERE user_id = $1", [user.id]);
    await ctx.db.query("DELETE FROM users WHERE id = $1", [user.id]);
    for (const dir of [...[...conversations, ...projects].map((c) => workspaceDir(ctx, c.id)), ...checkpoints.map((c) => checkpointDir(ctx, c.id))]) {
      await rm(dir, { recursive: true, force: true });
    }
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return { ok: true };
  });
}
