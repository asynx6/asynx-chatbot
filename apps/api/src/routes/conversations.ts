import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { conversationPatchSchema, runSchema, type Conversation, type Message } from "../../../../packages/shared/src/index.js";
import { runAssistant } from "../agent.js";
import {
  acquire, audit, checkpointDir, CONVERSATION_COLUMNS, listMessages, MESSAGE_COLUMNS, openStream,
  ownedConversation, requireUser, uuidParam, workspaceDir, type Context,
} from "../context.js";
import { AppError, notFound } from "../errors.js";
import { loadConnection } from "./providers.js";

function sourceList(message: Message): string {
  const sources = new Map(message.steps.flatMap((s) => s.sources ?? []).map((s) => [s.n, s]));
  return sources.size ? `\n\nSources:\n${[...sources.values()].map((s) => `[${s.n}] ${s.title} <${s.url}>`).join("\n")}` : "";
}

export async function conversationRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/conversations", async (request) => {
    const user = requireUser(request);
    const { q } = z.object({ q: z.string().max(100).default("") }).parse(request.query);
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    return ctx.db.query<Conversation>(
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations c WHERE user_id = $1 AND ($2 = '' OR title ILIKE $3 OR EXISTS
       (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content ILIKE $3))
       ORDER BY pinned DESC, updated_at DESC LIMIT 200`, [user.id, q, pattern]);
  });

  app.post("/api/conversations", async (request) => {
    const [row] = await ctx.db.query<Conversation>(
      `INSERT INTO conversations (id, user_id) VALUES ($1, $2) RETURNING ${CONVERSATION_COLUMNS}`,
      [randomUUID(), requireUser(request).id]);
    return row;
  });

  app.get("/api/conversations/:id", async (request) => {
    const conversation = await ownedConversation(ctx, requireUser(request).id, uuidParam(request));
    return { conversation, messages: await listMessages(ctx, conversation.id), busy: ctx.active.has(conversation.id) };
  });

  app.patch("/api/conversations/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    const input = conversationPatchSchema.parse(request.body);
    const [row] = await ctx.db.query<Conversation>(
      `UPDATE conversations SET title = COALESCE($2, title), pinned = COALESCE($3, pinned) WHERE id = $1
       RETURNING ${CONVERSATION_COLUMNS}`, [id, input.title ?? null, input.pinned ?? null]);
    return row;
  });

  app.delete("/api/conversations/:id", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    if (ctx.active.has(id)) throw new AppError(409, "conversation_busy");
    const checkpoints = await ctx.db.query<{ id: string }>("SELECT id FROM checkpoints WHERE conversation_id = $1", [id]);
    await ctx.db.query("DELETE FROM conversations WHERE id = $1", [id]);
    for (const terminal of ctx.terminals.get(id) ?? []) terminal.abort();
    for (const dir of [workspaceDir(ctx, id), ...checkpoints.map((c) => checkpointDir(ctx, c.id))]) {
      await rm(dir, { recursive: true, force: true });
    }
    await audit(ctx, user.id, "conversation.delete", { conversationId: id });
    return { ok: true };
  });

  app.get("/api/conversations/:id/export", async (request, reply) => {
    const conversation = await ownedConversation(ctx, requireUser(request).id, uuidParam(request));
    const { format } = z.object({ format: z.enum(["md", "json"]).default("md") }).parse(request.query);
    const messages = await listMessages(ctx, conversation.id);
    reply.header("content-disposition", `attachment; filename="conversation-${conversation.id}.${format}"`);
    if (format === "json") return { conversation, messages };
    reply.type("text/markdown; charset=utf-8");
    return [`# ${conversation.title || "Conversation"}`,
      ...messages.map((m) => `## ${m.role === "user" ? "User" : `Assistant (${m.model})`}\n\n${m.content}${sourceList(m)}`)].join("\n\n");
  });

  app.post("/api/conversations/:id/runs", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const conversation = await ownedConversation(ctx, user.id, id);
    const input = runSchema.parse(request.body);
    const provider = await loadConnection(ctx, user.id, input.providerId);
    const run = acquire(ctx, id, user.id);
    try {
      if (input.editMessageId) {
        if (!input.content) throw new AppError(400, "invalid_input");
        const rows = await ctx.db.query<{ seq: string }>(
          "SELECT seq FROM messages WHERE id = $1 AND conversation_id = $2 AND role = 'user'", [input.editMessageId, id]);
        if (!rows[0]) throw notFound();
        await ctx.db.query("DELETE FROM messages WHERE conversation_id = $1 AND seq >= $2", [id, rows[0].seq]);
      } else if (!input.content) {
        await ctx.db.query(
          `DELETE FROM messages WHERE conversation_id = $1 AND role = 'assistant' AND seq >
           COALESCE((SELECT max(seq) FROM messages WHERE conversation_id = $1 AND role = 'user'), 0)`, [id]);
      }

      let userMessage: Message | null = null;
      if (input.content) {
        const [row] = await ctx.db.query<Message>(
          `INSERT INTO messages (id, conversation_id, role, content, status) VALUES ($1, $2, 'user', $3, 'complete')
           RETURNING ${MESSAGE_COLUMNS}`, [randomUUID(), id, input.content]);
        userMessage = row!;
      }
      const history = await listMessages(ctx, id);
      if (history.at(-1)?.role !== "user") throw new AppError(400, "nothing_to_answer");

      const title = conversation.title || (input.content ?? "").replace(/\s+/g, " ").slice(0, 60);
      await ctx.db.query("UPDATE conversations SET title = $2, updated_at = now() WHERE id = $1", [id, title]);
      const [settings] = await ctx.db.query<{ instructions: string }>("SELECT instructions FROM users WHERE id = $1", [user.id]);

      const stream = openStream(reply, () => run.abort.abort());
      try {
        await runAssistant(ctx, {
          conversationId: id, run, input, connection: provider.connection, providerName: provider.name,
          instructions: settings!.instructions, history, userMessage, send: stream.send,
        });
      } catch (error) {
        request.log.error(error, "run crashed");
      } finally {
        stream.end();
      }
    } finally {
      ctx.active.delete(id);
    }
  });

  app.post("/api/conversations/:id/stop", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    ctx.active.get(id)?.abort.abort();
    return { ok: true };
  });

  app.post("/api/conversations/:id/approvals/:stepId", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    const { approved } = z.object({ approved: z.boolean() }).parse(request.body);
    const resolve = ctx.active.get(id)?.approvals.get(uuidParam(request, "stepId"));
    if (!resolve) throw notFound();
    resolve(approved);
    return { ok: true };
  });
}
