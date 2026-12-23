/**
 * The web app has no sign-in screen, so each browser gets its own private account
 * the first time it opens the app. The session token is the only credential.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Context } from "../context.js";
import { hashToken, newToken } from "../crypto.js";
import { AppError } from "../errors.js";
import { terminalInfo } from "../shell.js";

export const SESSION_COOKIE = "asx_session";
const SESSION_DAYS = 365;

/** The cookie, or the `x-session-token` header when `SESSION_HEADER` is enabled. */
export function sessionToken(request: FastifyRequest, config: { sessionHeader: boolean }): string | undefined {
  const header = request.headers["x-session-token"];
  return request.cookies[SESSION_COOKIE] ?? (config.sessionHeader && typeof header === "string" ? header : undefined);
}

export async function sessionRoutes(app: FastifyInstance, ctx: Context) {
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: ctx.config.cookieSameSite,
    secure: ctx.config.cookieSecure,
    // CHIPS: required when the app is embedded cross-site (COOKIE_SAMESITE=none).
    partitioned: ctx.config.cookieSameSite === "none",
    maxAge: SESSION_DAYS * 86_400,
  };

  app.post("/api/session", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const features = { webSearch: ctx.config.browserEngine !== "off", terminal: terminalInfo(ctx.config), stdioMcp: ctx.config.allowStdioMcp };
    const existing = sessionToken(request, ctx.config);
    if (request.user && existing) {
      await ctx.db.query("UPDATE sessions SET expires_at = now() + make_interval(days => $2) WHERE token_hash = $1",
        [hashToken(existing), SESSION_DAYS]);
      reply.setCookie(SESSION_COOKIE, existing, cookieOptions);
      return features;
    }
    if (!ctx.config.allowRegistration) throw new AppError(403, "registration_disabled");
    const id = randomUUID();
    const token = newToken();
    // The password column is unused by these accounts and can never match a hash.
    await ctx.db.query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, '!')", [id, `browser-${id}@local`]);
    await ctx.db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
      [hashToken(token), id, SESSION_DAYS]);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return { ...features, ...(ctx.config.sessionHeader && { sessionToken: token }) };
  });
}
