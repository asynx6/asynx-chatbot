import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { providerSchema, type Provider } from "../../../../packages/shared/src/index.js";
import { audit, requireUser, uuidParam, type Context } from "../context.js";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { AppError, notFound } from "../errors.js";
import { listModels, type ProviderConnection } from "../providers.js";

const COLUMNS = `id, name, kind, base_url AS "baseUrl", default_model AS "defaultModel", key_hint AS "keyHint"`;
const context = (userId: string, providerId: string) => `${userId}:${providerId}`;
const hint = (key: string) => (key.length >= 8 ? `…${key.slice(-4)}` : "…");

export async function loadConnection(ctx: Context, userId: string, id: string) {
  const [row] = await ctx.db.query<{ name: string; kind: ProviderConnection["kind"]; base_url: string; key_ciphertext: string | null }>(
    "SELECT name, kind, base_url, key_ciphertext FROM providers WHERE id = $1 AND user_id = $2", [id, userId]);
  if (!row) throw notFound();
  const apiKey = row.key_ciphertext ? decryptSecret(ctx.config.masterKey, row.key_ciphertext, context(userId, id)) : "";
  return { name: row.name, connection: { kind: row.kind, baseUrl: row.base_url, apiKey } satisfies ProviderConnection };
}

export async function providerRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/providers", async (request) =>
    ctx.db.query<Provider>(`SELECT ${COLUMNS} FROM providers WHERE user_id = $1 ORDER BY created_at`, [requireUser(request).id]));

  app.post("/api/providers", async (request) => {
    const user = requireUser(request);
    const input = providerSchema.parse(request.body);
    const id = randomUUID();
    const key = input.apiKey ?? "";
    const [row] = await ctx.db.query<Provider>(
      `INSERT INTO providers (id, user_id, name, kind, base_url, default_model, key_ciphertext, key_hint)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
      [id, user.id, input.name, input.kind, input.baseUrl, input.defaultModel,
        key ? encryptSecret(ctx.config.masterKey, key, context(user.id, id)) : null, key ? hint(key) : ""]);
    await audit(ctx, user.id, "provider.create", { providerId: id });
    return row;
  });

  app.put("/api/providers/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const input = providerSchema.parse(request.body);
    const [current] = await ctx.db.query<{ base_url: string; key_ciphertext: string | null }>(
      "SELECT base_url, key_ciphertext FROM providers WHERE id = $1 AND user_id = $2", [id, user.id]);
    if (!current) throw notFound();
    // A stored key must never be sent to a different origin than the one it was entered for.
    if (!input.apiKey && current.key_ciphertext && new URL(current.base_url).origin !== new URL(input.baseUrl).origin) {
      throw new AppError(400, "key_required_for_new_url");
    }
    const [row] = await ctx.db.query<Provider>(
      `UPDATE providers SET name = $3, kind = $4, base_url = $5, default_model = $6,
       key_ciphertext = COALESCE($7, key_ciphertext), key_hint = COALESCE($8, key_hint)
       WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [id, user.id, input.name, input.kind, input.baseUrl, input.defaultModel,
        input.apiKey ? encryptSecret(ctx.config.masterKey, input.apiKey, context(user.id, id)) : null,
        input.apiKey ? hint(input.apiKey) : null]);
    await audit(ctx, user.id, "provider.update", { providerId: id });
    return row;
  });

  app.delete("/api/providers/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const rows = await ctx.db.query("DELETE FROM providers WHERE id = $1 AND user_id = $2 RETURNING id", [id, user.id]);
    if (!rows.length) throw notFound();
    await audit(ctx, user.id, "provider.delete", { providerId: id });
    return { ok: true };
  });

  /** Also serves as the connection test. */
  app.get("/api/providers/:id/models", async (request) => {
    const { connection } = await loadConnection(ctx, requireUser(request).id, uuidParam(request));
    return { models: await listModels(ctx.fetcher, connection) };
  });
}
