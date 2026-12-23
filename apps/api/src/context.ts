import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { Conversation, Message, User } from "../../../packages/shared/src/index.js";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { AppError, notFound } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

export interface ActiveRun {
  userId: string;
  workspaceId: string;
  abort: AbortController;
  approvals: Map<string, (approved: boolean) => void>;
}

export interface Context {
  config: Config;
  db: Db;
  fetcher: SafeFetch;
  /** For pages chosen by the model: public addresses only, whatever the provider settings are. */
  web: SafeFetch;
  /** Open interactive terminals by conversation. */
  terminals: Map<string, Set<AbortController>>;
  /** One run or terminal command per conversation, so two writers never share a workspace. */
  active: Map<string, ActiveRun>;
}

declare module "fastify" {
  interface FastifyRequest { user: User | null }
}

export function requireUser(request: FastifyRequest): User {
  if (!request.user) throw new AppError(401, "unauthorized");
  return request.user;
}

export const uuidParam = (request: FastifyRequest, name = "id") =>
  z.uuid().parse((request.params as Record<string, string>)[name]);

export const workspaceDir = (ctx: Context, id: string) => path.join(ctx.config.dataDir, "workspaces", id);
export const checkpointDir = (ctx: Context, id: string) => path.join(ctx.config.dataDir, "checkpoints", id);

export async function ensureWorkspace(ctx: Context, conversationId: string): Promise<string> {
  const dir = workspaceDir(ctx, conversationId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** The directory a conversation works in: its own, or its project's when file sharing was switched on. */
export async function workspaceOf(ctx: Context, conversationId: string): Promise<string> {
  const [row] = await ctx.db.query<{ id: string }>(
    "SELECT CASE WHEN shared_files AND project_id IS NOT NULL THEN project_id ELSE id END AS id FROM conversations WHERE id = $1",
    [conversationId]);
  return row?.id ?? conversationId;
}

/** Locks a conversation and its workspace, so two writers never share a directory. */
export function acquire(ctx: Context, conversationId: string, userId: string, workspaceId = conversationId): ActiveRun {
  if (ctx.active.has(conversationId) || [...ctx.active.values()].some((r) => r.workspaceId === workspaceId)) {
    throw new AppError(409, "conversation_busy");
  }
  const run: ActiveRun = { userId, workspaceId, abort: new AbortController(), approvals: new Map() };
  ctx.active.set(conversationId, run);
  return run;
}

export const CONVERSATION_COLUMNS = `id, title, pinned, archived, instructions, project_id AS "projectId",
  shared_files AS "sharedFiles", parent_id AS "parentId", agent_id AS "agentId", updated_at AS "updatedAt"`;
export const MESSAGE_COLUMNS = `id, pinned, feedback, attachments, role, content, status, model, steps, error, input_tokens AS "inputTokens",
  output_tokens AS "outputTokens", latency_ms AS "latencyMs", created_at AS "createdAt"`;

/** Ownership check used by every conversation-scoped route. */
export async function ownedConversation(ctx: Context, userId: string, id: string): Promise<Conversation> {
  const [row] = await ctx.db.query<Conversation>(
    `SELECT ${CONVERSATION_COLUMNS} FROM conversations WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (!row) throw notFound();
  return row;
}

export const listMessages = (ctx: Context, conversationId: string) =>
  ctx.db.query<Message>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = $1 ORDER BY seq`, [conversationId]);

export const audit = (ctx: Context, userId: string, action: string, detail: Record<string, unknown> = {}) =>
  ctx.db.query("INSERT INTO audit_logs (user_id, action, detail) VALUES ($1, $2, $3)",
    [userId, action, JSON.stringify(detail)]);

/** Starts a server-sent event stream and returns a writer for it. */
export function openStream(reply: import("fastify").FastifyReply, onClose: () => void) {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    ...(reply.getHeaders() as Record<string, string>),
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    "x-accel-buffering": "no",
  });
  raw.flushHeaders();
  const heartbeat = setInterval(() => raw.write(": ping\n\n"), 15_000);
  raw.on("close", () => { clearInterval(heartbeat); onClose(); });
  return {
    send: (event: unknown) => { if (!raw.destroyed) raw.write(`data: ${JSON.stringify(event)}\n\n`); },
    end: () => { if (!raw.destroyed) raw.end(); },
  };
}
