import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

export interface User { id: string }

export interface ActiveRun {
  userId: string;
  abort: AbortController;
  approvals: Map<string, (approved: boolean) => void>;
}

export interface Context {
  config: Config;
  db: Db;
  fetcher: SafeFetch;
  /** For pages chosen by the model: public addresses only, whatever the provider settings are. */
  web: SafeFetch;
  runs: Map<string, ActiveRun>;
}

declare module "fastify" {
  interface FastifyRequest { user: User | null }
}

export function requireUser(request: FastifyRequest): User {
  if (!request.user) throw new AppError(401, "unauthorized");
  return request.user;
}

/** Every account has one workspace: the Files page, the terminal and tool calls all see it. */
export async function ensureWorkspace(ctx: Context, userId: string): Promise<string> {
  const dir = path.join(ctx.config.dataDir, "workspaces", userId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Starts a server-sent event stream and returns a writer for it. */
export function openStream(reply: FastifyReply, onClose: () => void) {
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
