import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { providerSchema, providerSettingsSchema, type Provider } from "../../../../packages/shared/src/index.js";
import { audit, requireUser, uuidParam, type Context } from "../context.js";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { AppError, notFound } from "../errors.js";
import { listModels, type ProviderConnection } from "../providers.js";

const COLUMNS = `id, name, kind, base_url AS "baseUrl", default_model AS "defaultModel", key_hint AS "keyHint",
  settings, headers_ciphertext`;
const context = (userId: string, providerId: string) => `${userId}:${providerId}`;
const headerContext = (userId: string, providerId: string) => `${userId}:${providerId}:headers`;
const hint = (key: string) => (key.length >= 8 ? `…${key.slice(-4)}` : "…");
type Row = Omit<Provider, "headerNames"> & { headers_ciphertext: string | null };

function decryptHeaders(ctx: Context, userId: string, id: string, stored: string | null): Record<string, string> {
  return stored ? (JSON.parse(decryptSecret(ctx.config.masterKey, stored, headerContext(userId, id))) as Record<string, string>) : {};
}

/** Header values may be secrets, so only their names leave the server. */
function present(ctx: Context, userId: string, { headers_ciphertext, ...row }: Row): Provider {
  return {
    ...row,
    settings: providerSettingsSchema.parse(row.settings),
    headerNames: Object.keys(decryptHeaders(ctx, userId, row.id, headers_ciphertext)),
  };
}

export async function loadConnection(ctx: Context, userId: string, id: string) {
  const [row] = await ctx.db.query<{
    name: string; kind: ProviderConnection["kind"]; base_url: string; key_ciphertext: string | null;
    headers_ciphertext: string | null; settings: unknown;
  }>("SELECT name, kind, base_url, key_ciphertext, headers_ciphertext, settings FROM providers WHERE id = $1 AND user_id = $2", [id, userId]);
  if (!row) throw notFound();
  const apiKey = row.key_ciphertext ? decryptSecret(ctx.config.masterKey, row.key_ciphertext, context(userId, id)) : "";
  const connection: ProviderConnection = {
    kind: row.kind, baseUrl: row.base_url, apiKey,
    headers: decryptHeaders(ctx, userId, id, row.headers_ciphertext),
    settings: providerSettingsSchema.parse(row.settings),
  };
  return { name: row.name, connection };
}

export async function providerRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/providers", async (request) => {
    const user = requireUser(request);
    const rows = await ctx.db.query<Row>(`SELECT ${COLUMNS} FROM providers WHERE user_id = $1 ORDER BY created_at`, [user.id]);
    return rows.map((row) => present(ctx, user.id, row));
  });

  const sealHeaders = (userId: string, id: string, headers: Record<string, string>) =>
    Object.keys(headers).length ? encryptSecret(ctx.config.masterKey, JSON.stringify(headers), headerContext(userId, id)) : null;

  app.post("/api/providers", async (request) => {
    const user = requireUser(request);
    const input = providerSchema.parse(request.body);
    const id = randomUUID();
    const key = input.apiKey ?? "";
    const [row] = await ctx.db.query<Row>(
      `INSERT INTO providers (id, user_id, name, kind, base_url, default_model, key_ciphertext, key_hint, settings, headers_ciphertext)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${COLUMNS}`,
      [id, user.id, input.name, input.kind, input.baseUrl, input.defaultModel,
        key ? encryptSecret(ctx.config.masterKey, key, context(user.id, id)) : null, key ? hint(key) : "",
        JSON.stringify(input.settings), sealHeaders(user.id, id, input.headers ?? {})]);
    await audit(ctx, user.id, "provider.create", { providerId: id });
    return present(ctx, user.id, row!);
  });

  app.put("/api/providers/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const input = providerSchema.parse(request.body);
    const [current] = await ctx.db.query<{ base_url: string; key_ciphertext: string | null; headers_ciphertext: string | null }>(
      "SELECT base_url, key_ciphertext, headers_ciphertext FROM providers WHERE id = $1 AND user_id = $2", [id, user.id]);
    if (!current) throw notFound();
    // Stored secrets must never be sent to a different origin than the one they were entered for.
    const moved = new URL(current.base_url).origin !== new URL(input.baseUrl).origin;
    if (moved && ((!input.apiKey && current.key_ciphertext) || (!input.headers && current.headers_ciphertext))) {
      throw new AppError(400, "key_required_for_new_url");
    }
    const [row] = await ctx.db.query<Row>(
      `UPDATE providers SET name = $3, kind = $4, base_url = $5, default_model = $6,
       key_ciphertext = COALESCE($7, key_ciphertext), key_hint = COALESCE($8, key_hint), settings = $9,
       headers_ciphertext = CASE WHEN $10 THEN $11 ELSE headers_ciphertext END
       WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [id, user.id, input.name, input.kind, input.baseUrl, input.defaultModel,
        input.apiKey ? encryptSecret(ctx.config.masterKey, input.apiKey, context(user.id, id)) : null,
        input.apiKey ? hint(input.apiKey) : null, JSON.stringify(input.settings),
        input.headers !== undefined, input.headers ? sealHeaders(user.id, id, input.headers) : null]);
    await audit(ctx, user.id, "provider.update", { providerId: id });
    return present(ctx, user.id, row!);
  });

  app.patch("/api/providers/:id/favorites", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const input = z.object({ model: z.string().trim().min(1).max(200), favorite: z.boolean() }).parse(request.body);
    const [row] = await ctx.db.query<{ settings: unknown }>("SELECT settings FROM providers WHERE id = $1 AND user_id = $2", [id, user.id]);
    if (!row) throw notFound();
    const settings = providerSettingsSchema.parse(row.settings);
    const known = settings.models.find((m) => m.id === input.model);
    if (known) known.favorite = input.favorite;
    else if (input.favorite) settings.models.push({ id: input.model, favorite: true, note: "" });
    const checked = providerSettingsSchema.safeParse(settings);
    if (!checked.success) throw new AppError(400, "invalid_input");
    await ctx.db.query("UPDATE providers SET settings = $2 WHERE id = $1", [id, JSON.stringify(checked.data)]);
    return { ok: true };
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
