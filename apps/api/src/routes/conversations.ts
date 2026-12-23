import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { conversationCreateSchema, conversationPatchSchema, messagePatchSchema, runSchema, type AgentTool, type Conversation, type Message } from "../../../../packages/shared/src/index.js";
import { runAssistant } from "../agent.js";
import {
  acquire, audit, checkpointDir, CONVERSATION_COLUMNS, listMessages, MESSAGE_COLUMNS, openStream,
  ensureWorkspace, ownedConversation, requireUser, uuidParam, workspaceDir, workspaceOf, type Context,
} from "../context.js";
import { AppError, notFound } from "../errors.js";
import { readWorkspaceFile, snapshot } from "../workspace.js";
import { loadConnection } from "./providers.js";

function sourceList(message: Message): string {
  const sources = new Map(message.steps.flatMap((s) => s.sources ?? []).map((s) => [s.n, s]));
  return sources.size ? `\n\nSources:\n${[...sources.values()].map((s) => `[${s.n}] ${s.title} <${s.url}>`).join("\n")}` : "";
}

export async function conversationRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/conversations", async (request) => {
    const user = requireUser(request);
    const { q, archived } = z.object({ q: z.string().max(100).default(""), archived: z.enum(["true", "false"]).default("false") })
      .parse(request.query);
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    return ctx.db.query<Conversation>(
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations c WHERE user_id = $1 AND (archived = $4 OR $2 <> '') AND ($2 = '' OR title ILIKE $3 OR EXISTS
       (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content ILIKE $3))
       ORDER BY pinned DESC, updated_at DESC LIMIT 200`, [user.id, q, pattern, archived === "true"]);
  });

  const assertProject = async (userId: string, projectId: string) => {
    const rows = await ctx.db.query("SELECT 1 FROM projects WHERE id = $1 AND user_id = $2", [projectId, userId]);
    if (!rows.length) throw notFound();
  };

  app.post("/api/conversations", async (request) => {
    const user = requireUser(request);
    const input = conversationCreateSchema.parse(request.body ?? {});
    if (input.projectId) await assertProject(user.id, input.projectId);
    if (input.agentId) {
      const rows = await ctx.db.query("SELECT 1 FROM agents WHERE id = $1 AND user_id = $2", [input.agentId, user.id]);
      if (!rows.length) throw notFound();
    }
    const [row] = await ctx.db.query<Conversation>(
      `INSERT INTO conversations (id, user_id, project_id, shared_files, agent_id) VALUES ($1, $2, $3, $4, $5) RETURNING ${CONVERSATION_COLUMNS}`,
      [randomUUID(), user.id, input.projectId ?? null, Boolean(input.projectId && input.sharedFiles), input.agentId ?? null]);
    if (row!.sharedFiles) await audit(ctx, user.id, "project.files.shared", { conversationId: row!.id, projectId: row!.projectId });
    return row;
  });

  /** Copies the history up to a message, and the workspace, into a new conversation. */
  app.post("/api/conversations/:id/branch", async (request) => {
    const user = requireUser(request);
    const source = await ownedConversation(ctx, user.id, uuidParam(request));
    const { messageId } = z.object({ messageId: z.uuid() }).parse(request.body);
    const [last] = await ctx.db.query<{ seq: string }>("SELECT seq FROM messages WHERE id = $1 AND conversation_id = $2", [messageId, source.id]);
    if (!last) throw notFound();
    if (ctx.active.has(source.id)) throw new AppError(409, "conversation_busy");
    const id = randomUUID();
    await ctx.db.query(
      `INSERT INTO conversations (id, user_id, title, instructions, project_id, shared_files, parent_id, agent_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, user.id, source.title, source.instructions, source.projectId, source.sharedFiles, source.id, source.agentId]);
    const rows = await ctx.db.query<{ id: string }>(
      "SELECT id FROM messages WHERE conversation_id = $1 AND seq <= $2 ORDER BY seq", [source.id, last.seq]);
    for (const message of rows) {
      await ctx.db.query(
        `INSERT INTO messages (id, conversation_id, role, content, status, model, steps, error, attachments, created_at)
         SELECT $2, $3, role, content, status, model, steps, error, attachments, created_at FROM messages WHERE id = $1`,
        [message.id, randomUUID(), id]);
    }
    if (!source.sharedFiles) await snapshot(await ensureWorkspace(ctx, source.id), await ensureWorkspace(ctx, id));
    return { id };
  });

  app.patch("/api/conversations/:id/messages/:messageId", async (request) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    const input = messagePatchSchema.parse(request.body);
    const rows = await ctx.db.query(
      `UPDATE messages SET pinned = COALESCE($3, pinned), feedback = COALESCE($4, feedback)
       WHERE id = $1 AND conversation_id = $2 RETURNING id`,
      [uuidParam(request, "messageId"), id, input.pinned ?? null, input.feedback ?? null]);
    if (!rows.length) throw notFound();
    return { ok: true };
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
    if (input.projectId) await assertProject(user.id, input.projectId);
    if ((input.projectId !== undefined || input.sharedFiles !== undefined) && ctx.active.has(id)) {
      throw new AppError(409, "conversation_busy"); // the workspace must not change under a run
    }
    const [row] = await ctx.db.query<Conversation>(
      `UPDATE conversations SET title = COALESCE($2, title), pinned = COALESCE($3, pinned), archived = COALESCE($4, archived),
       instructions = COALESCE($5, instructions), project_id = CASE WHEN $6 THEN $7::uuid ELSE project_id END,
       shared_files = COALESCE($8, shared_files) AND (CASE WHEN $6 THEN $7::uuid ELSE project_id END) IS NOT NULL
       WHERE id = $1 RETURNING ${CONVERSATION_COLUMNS}`,
      [id, input.title ?? null, input.pinned ?? null, input.archived ?? null, input.instructions ?? null,
        input.projectId !== undefined, input.projectId ?? null, input.sharedFiles ?? null]);
    if (input.projectId !== undefined || input.sharedFiles !== undefined) {
      for (const terminal of ctx.terminals.get(id) ?? []) terminal.abort(); // they are bound to the old directory
    }
    if (input.sharedFiles && row!.sharedFiles) await audit(ctx, user.id, "project.files.shared", { conversationId: id, projectId: row!.projectId });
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
    if (input.mode === "agent" && !provider.connection.settings.tools) throw new AppError(400, "tools_disabled");
    const workspace = await workspaceOf(ctx, id);
    const root = await ensureWorkspace(ctx, workspace);
    const attachments = input.content ? input.attachments : [];
    for (const path of attachments) await readWorkspaceFile(root, path); // must exist and be a regular file
    const run = acquire(ctx, id, user.id, workspace);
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
          `INSERT INTO messages (id, conversation_id, role, content, status, attachments)
           VALUES ($1, $2, 'user', $3, 'complete', $4) RETURNING ${MESSAGE_COLUMNS}`,
          [randomUUID(), id, input.content, JSON.stringify(attachments)]);
        userMessage = row!;
      }
      const history = await listMessages(ctx, id);
      if (history.at(-1)?.role !== "user") throw new AppError(400, "nothing_to_answer");

      const title = conversation.title || (input.content ?? "").replace(/\s+/g, " ").slice(0, 60);
      await ctx.db.query("UPDATE conversations SET title = $2, updated_at = now() WHERE id = $1", [id, title]);
      const [settings] = await ctx.db.query<{ instructions: string }>("SELECT instructions FROM users WHERE id = $1", [user.id]);
      const [project] = await ctx.db.query<{ instructions: string }>(
        "SELECT instructions FROM projects WHERE id = $1", [conversation.projectId]);
      const [agent] = await ctx.db.query<{ instructions: string; tools: AgentTool[] }>(
        "SELECT instructions, tools FROM agents WHERE id = $1", [conversation.agentId]);
      const instructions = [settings!.instructions, project?.instructions, agent?.instructions, conversation.instructions].filter(Boolean).join("\n\n");

      const stream = openStream(reply, () => run.abort.abort());
      try {
        await runAssistant(ctx, {
          conversationId: id, run, input, connection: provider.connection, providerName: provider.name,
          instructions, workspace, history, userMessage, send: stream.send, agentTools: agent?.tools,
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
