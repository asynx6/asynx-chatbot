import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { projectSchema, type Project } from "../../../../packages/shared/src/index.js";
import { audit, requireUser, uuidParam, workspaceDir, type Context } from "../context.js";
import { notFound } from "../errors.js";

const COLUMNS = `id, name, description, instructions, archived, updated_at AS "updatedAt"`;

export async function projectRoutes(app: FastifyInstance, ctx: Context) {
  const owned = async (request: FastifyRequest) => {
    const user = requireUser(request);
    const [project] = await ctx.db.query<Project>(`SELECT ${COLUMNS} FROM projects WHERE id = $1 AND user_id = $2`, [uuidParam(request), user.id]);
    if (!project) throw notFound();
    return { user, project };
  };

  app.get("/api/projects", async (request) =>
    ctx.db.query<Project>(`SELECT ${COLUMNS} FROM projects WHERE user_id = $1 ORDER BY archived, updated_at DESC`, [requireUser(request).id]));

  app.post("/api/projects", async (request) => {
    const user = requireUser(request);
    const input = projectSchema.parse(request.body);
    const [row] = await ctx.db.query<Project>(
      `INSERT INTO projects (id, user_id, name, description, instructions, archived) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
      [randomUUID(), user.id, input.name, input.description, input.instructions, input.archived]);
    return row;
  });

  app.put("/api/projects/:id", async (request) => {
    const { project } = await owned(request);
    const input = projectSchema.parse(request.body);
    const [row] = await ctx.db.query<Project>(
      `UPDATE projects SET name = $2, description = $3, instructions = $4, archived = $5, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [project.id, input.name, input.description, input.instructions, input.archived]);
    return row;
  });

  app.delete("/api/projects/:id", async (request) => {
    const { user, project } = await owned(request);
    for (const run of ctx.active.values()) if (run.workspaceId === project.id) run.abort.abort();
    const sharing = await ctx.db.query<{ id: string }>("SELECT id FROM conversations WHERE project_id = $1 AND shared_files", [project.id]);
    for (const { id } of sharing) for (const terminal of ctx.terminals.get(id) ?? []) terminal.abort();
    await ctx.db.query("UPDATE conversations SET shared_files = false WHERE project_id = $1", [project.id]);
    await ctx.db.query("DELETE FROM projects WHERE id = $1", [project.id]);
    await rm(workspaceDir(ctx, project.id), { recursive: true, force: true });
    await audit(ctx, user.id, "project.delete", { projectId: project.id });
    return { ok: true };
  });
}
