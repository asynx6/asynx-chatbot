import { rm } from "node:fs/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Checkpoint, CommandEvent } from "../../../../packages/shared/src/index.js";
import { createCheckpoint } from "../checkpoints.js";
import {
  acquire, audit, checkpointDir, ensureWorkspace, openStream, ownedConversation, requireUser, uuidParam, type Context,
} from "../context.js";
import { notFound } from "../errors.js";
import { runCommand } from "../runner-client.js";
import { compare, deleteWorkspaceFile, listFiles, readWorkspaceFile, restore, writeWorkspaceFile } from "../workspace.js";

const pathQuery = z.object({ path: z.string().min(1).max(500) });

/** Content sniffing by magic bytes. SVG and HTML are deliberately never served inline. */
function imageType(data: Buffer): string | null {
  if (data.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (data.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (data.subarray(0, 4).toString() === "GIF8") return "image/gif";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

export async function workspaceRoutes(app: FastifyInstance, ctx: Context) {
  const owned = async (request: FastifyRequest) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    await ownedConversation(ctx, user.id, id);
    return { user, id, root: await ensureWorkspace(ctx, id) };
  };
  /** Holds the workspace lock while `action` modifies it. */
  const locked = async <T>(id: string, userId: string, action: () => Promise<T>) => {
    acquire(ctx, id, userId);
    try {
      return await action();
    } finally {
      ctx.active.delete(id);
    }
  };

  app.get("/api/conversations/:id/files", async (request) => listFiles((await owned(request)).root));

  app.get("/api/conversations/:id/file", async (request) => {
    const { root } = await owned(request);
    const data = await readWorkspaceFile(root, pathQuery.parse(request.query).path);
    const image = imageType(data) !== null;
    const binary = image || data.subarray(0, 8_000).includes(0);
    return { binary, image, content: binary ? "" : data.toString("utf8") };
  });

  app.get("/api/conversations/:id/raw", async (request, reply) => {
    const { root } = await owned(request);
    const { path } = pathQuery.parse(request.query);
    const data = await readWorkspaceFile(root, path);
    const type = imageType(data);
    if (!type) reply.header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.split("/").pop()!)}`);
    return reply.type(type ?? "application/octet-stream").send(data);
  });

  app.put("/api/conversations/:id/file", { bodyLimit: 8 * 1024 * 1024 }, async (request) => {
    const { user, id, root } = await owned(request);
    const input = z.object({ path: z.string().min(1).max(500), content: z.string(), encoding: z.enum(["utf8", "base64"]).default("utf8") })
      .parse(request.body);
    await locked(id, user.id, () => writeWorkspaceFile(root, input.path, Buffer.from(input.content, input.encoding)));
    await audit(ctx, user.id, "file.write", { conversationId: id, path: input.path });
    return { ok: true };
  });

  app.delete("/api/conversations/:id/file", async (request) => {
    const { user, id, root } = await owned(request);
    const { path } = pathQuery.parse(request.query);
    await locked(id, user.id, () => deleteWorkspaceFile(root, path));
    await audit(ctx, user.id, "file.delete", { conversationId: id, path });
    return { ok: true };
  });

  app.get("/api/conversations/:id/checkpoints", async (request) => {
    const { id } = await owned(request);
    return ctx.db.query<Checkpoint>(
      `SELECT id, label, created_at AS "createdAt" FROM checkpoints WHERE conversation_id = $1 ORDER BY created_at DESC`, [id]);
  });

  app.post("/api/conversations/:id/checkpoints", async (request) => {
    const { user, id } = await owned(request);
    const { label } = z.object({ label: z.string().trim().max(100).default("") }).parse(request.body);
    return locked(id, user.id, () => createCheckpoint(ctx, id, label));
  });

  const ownedCheckpoint = async (request: FastifyRequest) => {
    const scope = await owned(request);
    const checkpointId = uuidParam(request, "checkpointId");
    const rows = await ctx.db.query("SELECT 1 FROM checkpoints WHERE id = $1 AND conversation_id = $2", [checkpointId, scope.id]);
    if (!rows.length) throw notFound();
    return { ...scope, checkpointId, snapshotDir: checkpointDir(ctx, checkpointId) };
  };

  app.get("/api/conversations/:id/checkpoints/:checkpointId/diff", async (request) => {
    const { snapshotDir, root } = await ownedCheckpoint(request);
    return compare(snapshotDir, root);
  });

  app.post("/api/conversations/:id/checkpoints/:checkpointId/restore", async (request) => {
    const { user, id, root, snapshotDir, checkpointId } = await ownedCheckpoint(request);
    await locked(id, user.id, () => restore(snapshotDir, root));
    await audit(ctx, user.id, "checkpoint.restore", { conversationId: id, checkpointId });
    return { ok: true };
  });

  app.delete("/api/conversations/:id/checkpoints/:checkpointId", async (request) => {
    const { checkpointId, snapshotDir } = await ownedCheckpoint(request);
    await ctx.db.query("DELETE FROM checkpoints WHERE id = $1", [checkpointId]);
    await rm(snapshotDir, { recursive: true, force: true });
    return { ok: true };
  });

  app.post("/api/conversations/:id/commands", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { user, id } = await owned(request);
    const { command } = z.object({ command: z.string().trim().min(1).max(20_000) }).parse(request.body);
    const run = acquire(ctx, id, user.id);
    try {
      await audit(ctx, user.id, "terminal.command", { conversationId: id });
      const stream = openStream(reply, () => run.abort.abort());
      try {
        await runCommand(ctx.config.runnerSocket, id, command, (event: CommandEvent) => stream.send(event), run.abort.signal);
      } finally {
        stream.end();
      }
    } finally {
      ctx.active.delete(id);
    }
  });
}
