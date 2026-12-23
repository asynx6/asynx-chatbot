import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser, type Context } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { CATALOG } from "../skill-catalog.js";
import { installedPacks, installFromCatalog, installFromUrl, installUpload, uninstall } from "../skills.js";

export async function skillRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/skills", async (request) => {
    const installed = await installedPacks(ctx.config, requireUser(request).id);
    const summary = (p: { id: string; name: string; description: string; details: string; category: string; icon: string; author: string; permissions: string[]; repo?: string }) =>
      ({ id: p.id, name: p.name, description: p.description, details: p.details, category: p.category, icon: p.icon, author: p.author, permissions: p.permissions, repo: p.repo });
    const offered = CATALOG.filter((c) => !installed.some((p) => p.id === c.id)).map((c) => ({ ...summary(c), installed: false, version: "not installed" }));
    return {
      packs: [...installed.map((p) => ({ ...summary(p), installed: true, version: `${p.skills.length} skill${p.skills.length === 1 ? "" : "s"}${p.commit ? ` · ${p.commit}` : ""}` })), ...offered]
        .sort((a, b) => a.name.localeCompare(b.name)),
      skills: installed.flatMap((p) => p.skills.map((s) => ({ pack: p.id, folder: s.folder, description: s.description.slice(0, 200) }))),
    };
  });

  const limit = { rateLimit: { max: 30, timeWindow: "1 minute" } };

  app.post("/api/skills/install", { config: limit }, async (request) => {
    const user = requireUser(request);
    const { id, url } = z.object({ id: z.string().max(100).optional(), url: z.string().max(500).optional() }).parse(request.body);
    const entry = CATALOG.find((c) => c.id === id);
    if (!entry && !url) throw notFound();
    const pack = entry ? await installFromCatalog(ctx.config, user.id, entry) : await installFromUrl(ctx.config, user.id, url!);
    return { id: pack.id, name: pack.name, skills: pack.skills.length };
  });

  app.post("/api/skills/upload", { config: limit, bodyLimit: 14 * 1024 * 1024 }, async (request) => {
    const user = requireUser(request);
    const { name, data } = z.object({ name: z.string().min(1).max(200), data: z.string() }).parse(request.body);
    const content = Buffer.from(data, "base64");
    if (content.length > 10 * 1024 * 1024) throw new AppError(413, "skill_too_large");
    const pack = await installUpload(ctx.config, user.id, name, content);
    return { id: pack.id, name: pack.name, skills: pack.skills.length };
  });

  app.delete("/api/skills/:id", async (request) => {
    const user = requireUser(request);
    await uninstall(ctx.config, user.id, (request.params as { id: string }).id);
    return { ok: true };
  });
}
