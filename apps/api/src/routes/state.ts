import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser, type Context } from "../context.js";
import { decryptSecret, encryptSecret } from "../crypto.js";

const KEYS = ["settings", "chats", "workspace"] as const;

export async function stateRoutes(app: FastifyInstance, ctx: Context) {
  // Settings hold provider API keys, so every document is encrypted at rest.
  const context = (userId: string, key: string) => `state:${userId}:${key}`;

  app.get("/api/state", async (request) => {
    const user = requireUser(request);
    const rows = await ctx.db.query<{ key: string; value: string }>("SELECT key, value FROM user_state WHERE user_id = $1", [user.id]);
    return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(decryptSecret(ctx.config.masterKey, r.value, context(user.id, r.key))) as unknown]));
  });

  app.put("/api/state/:key", { bodyLimit: 8 * 1024 * 1024 }, async (request) => {
    const user = requireUser(request);
    const key = z.enum(KEYS).parse((request.params as { key: string }).key);
    const value = z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).parse(request.body);
    await ctx.db.query(
      `INSERT INTO user_state (user_id, key, value) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [user.id, key, encryptSecret(ctx.config.masterKey, JSON.stringify(value), context(user.id, key))]);
    return { ok: true };
  });
}
