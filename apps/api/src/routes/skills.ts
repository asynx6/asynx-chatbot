import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { skillSchema, type CommandEvent } from "../../../../packages/shared/src/index.js";
import { audit, ensureWorkspace, openStream, requireUser, uuidParam, workspaceDir, type Context } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { runCommand } from "../runner-client.js";
import { checksum, installFiles, listSkills, scriptCommand } from "../skills.js";

const MAX_SKILLS = 50;

export async function skillRoutes(app: FastifyInstance, ctx: Context) {
  const owned = async (request: FastifyRequest) => {
    const user = requireUser(request);
    const id = uuidParam(request);
    const skill = (await listSkills(ctx, user.id)).find((s) => s.id === id);
    if (!skill) throw notFound();
    return { user, skill };
  };

  app.get("/api/skills", async (request) => listSkills(ctx, requireUser(request).id));

  /** Installing stores the manifest. Nothing in it is executed. */
  app.post("/api/skills", async (request) => {
    const user = requireUser(request);
    const manifest = skillSchema.parse(request.body);
    const existing = await listSkills(ctx, user.id);
    if (existing.some((s) => s.name === manifest.name)) throw new AppError(409, "skill_exists");
    if (existing.length >= MAX_SKILLS) throw new AppError(413, "quota_exceeded");
    const id = randomUUID();
    await ctx.db.query("INSERT INTO skills (id, user_id, name, manifest, checksum) VALUES ($1, $2, $3, $4, $5)",
      [id, user.id, manifest.name, JSON.stringify(manifest), checksum(manifest)]);
    await audit(ctx, user.id, "skill.install", { skill: manifest.name, checksum: checksum(manifest) });
    return { id };
  });

  app.put("/api/skills/:id", async (request) => {
    const { user, skill } = await owned(request);
    const manifest = skillSchema.parse(request.body);
    if (manifest.name !== skill.name) throw new AppError(400, "invalid_input");
    await ctx.db.query("UPDATE skills SET manifest = $2, checksum = $3, updated_at = now() WHERE id = $1",
      [skill.id, JSON.stringify(manifest), checksum(manifest)]);
    await audit(ctx, user.id, "skill.update", { skill: skill.name, checksum: checksum(manifest) });
    return { ok: true };
  });

  app.patch("/api/skills/:id", async (request) => {
    const { skill } = await owned(request);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(request.body);
    await ctx.db.query("UPDATE skills SET enabled = $2 WHERE id = $1", [skill.id, enabled]);
    return { ok: true };
  });

  app.delete("/api/skills/:id", async (request) => {
    const { user, skill } = await owned(request);
    await ctx.db.query("DELETE FROM skills WHERE id = $1", [skill.id]);
    await audit(ctx, user.id, "skill.uninstall", { skill: skill.name });
    return { ok: true };
  });

  app.get("/api/skills/:id/export", async (request, reply) => {
    const { skill } = await owned(request);
    reply.header("content-disposition", `attachment; filename="${skill.name}.skill.json"`);
    return skillSchema.parse(skill);
  });

  /** Runs one script in a throwaway sandbox that is deleted afterwards. */
  app.post("/api/skills/:id/test", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { user, skill } = await owned(request);
    const { file } = z.object({ file: z.string().max(100) }).parse(request.body);
    if (!skill.permissions.includes("run_command")) throw new AppError(403, "skill_permission");
    const command = Object.hasOwn(skill.files, file) ? scriptCommand(file) : null;
    if (!command) throw new AppError(400, "invalid_input");

    const workspace = randomUUID();
    const abort = new AbortController();
    try {
      await installFiles(await ensureWorkspace(ctx, workspace), "", skill.files);
      await audit(ctx, user.id, "skill.test", { skill: skill.name, file });
      const stream = openStream(reply, () => abort.abort());
      try {
        await runCommand(ctx.config.runnerSocket, workspace, command, (event: CommandEvent) => stream.send(event), abort.signal);
      } finally {
        stream.end();
      }
    } finally {
      await rm(workspaceDir(ctx, workspace), { recursive: true, force: true });
    }
  });
}
