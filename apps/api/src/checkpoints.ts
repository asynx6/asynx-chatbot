import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { Checkpoint } from "../../../packages/shared/src/index.js";
import { checkpointDir, ensureWorkspace, workspaceOf, type Context } from "./context.js";
import { snapshot } from "./workspace.js";

const KEEP = 20;

export async function createCheckpoint(ctx: Context, conversationId: string, label: string): Promise<Checkpoint> {
  const id = randomUUID();
  const workspace = await workspaceOf(ctx, conversationId);
  await snapshot(await ensureWorkspace(ctx, workspace), checkpointDir(ctx, id));
  const [row] = await ctx.db.query<Checkpoint>(
    `INSERT INTO checkpoints (id, conversation_id, label, workspace_id) VALUES ($1, $2, $3, $4)
     RETURNING id, label, created_at AS "createdAt"`, [id, conversationId, label, workspace]);
  const old = await ctx.db.query<{ id: string }>(
    "SELECT id FROM checkpoints WHERE conversation_id = $1 ORDER BY created_at DESC OFFSET $2", [conversationId, KEEP]);
  for (const entry of old) {
    await ctx.db.query("DELETE FROM checkpoints WHERE id = $1", [entry.id]);
    await rm(checkpointDir(ctx, entry.id), { recursive: true, force: true });
  }
  return row!;
}
