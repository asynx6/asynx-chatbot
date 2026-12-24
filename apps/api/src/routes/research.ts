import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { openStream, requireUser, type Context } from "../context.js";
import { AppError } from "../errors.js";
import { clarify } from "../research/plan.js";
import { cancelResearch, isActive, startResearch, stopForDelete, subscribe } from "../research/jobs.js";
import { createRun, deleteRun, finishRun, getRun, interruptRunning, listEvents, listRuns, type StoredEvent } from "../research/store.js";
import { exportFileName, exportMarkdown, exportPdf } from "../research/export.js";

const provider = z.object({ name: z.string().max(100), baseUrl: z.url().max(500), apiKey: z.string().max(500) });

const schema = z.object({
  query: z.string().min(1).max(500),
  mode: z.enum(["quick", "deep", "max"]).default("quick"),
  /** Without a connected model the brief lists what each source says. */
  provider: provider.optional(),
  model: z.string().max(200).optional(),
  /** Optional second model for passage extraction; planning, writing and verification keep `model`. */
  fastProvider: provider.optional(),
  fastModel: z.string().max(200).optional(),
});

export async function researchRoutes(app: FastifyInstance, ctx: Context) {
  // A run left in "running" by an earlier process can never finish; the user can start it again.
  await interruptRunning(ctx);

  app.post("/api/research", { config: { rateLimit: { max: ctx.config.researchRateLimit, timeWindow: "1 minute" } } }, async (request) => {
    const user = requireUser(request);
    const body = schema.parse(request.body);
    const { query, mode, model } = body;
    const primary = body.provider ?? body.fastProvider;
    if (ctx.config.browserEngine === "off") throw new AppError(409, "search_not_configured");
    const [busy] = await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM research_runs WHERE user_id = $1 AND status = 'running'", [user.id]);
    if ((busy?.n ?? 0) >= 2) throw new AppError(429, "research_busy");
    const run = await createRun(ctx, user.id, { question: query, mode });
    const chosen = body.provider && model ? { provider: { baseUrl: body.provider.baseUrl, apiKey: body.provider.apiKey }, model } : undefined;
    const fast = body.fastModel && (body.fastProvider ?? body.provider)
      ? { provider: { baseUrl: (body.fastProvider ?? body.provider)!.baseUrl, apiKey: (body.fastProvider ?? body.provider)!.apiKey }, model: body.fastModel }
      : undefined;
    startResearch(ctx, run, chosen || fast ? { provider: { baseUrl: (primary ?? body.provider)!.baseUrl, apiKey: (primary ?? body.provider)!.apiKey }, model: model ?? body.fastModel!, ...(chosen && fast ? { fast } : {}) } : undefined, body.provider?.name);
    return { id: run.id };
  });

  app.post("/api/research/clarify", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    requireUser(request);
    const { query, mode, provider, model } = schema.parse(request.body);
    if (!provider || !model) return { questions: [] };
    try {
      return { questions: await clarify(ctx, query, mode, { provider: { baseUrl: provider.baseUrl, apiKey: provider.apiKey }, model }, AbortSignal.timeout(45_000)) };
    } catch (error) {
      request.log.warn(error);
      throw new AppError(502, "provider_error");
    }
  });

  app.get("/api/research", async (request) => {
    const user = requireUser(request);
    const q = (request.query as { q?: unknown } | undefined)?.q;
    return { runs: await listRuns(ctx, user.id, typeof q === "string" ? q.slice(0, 200) : undefined) };
  });

  app.get("/api/research/:id", async (request) => {
    const user = requireUser(request);
    const run = await getRun(ctx, user.id, (request.params as { id: string }).id);
    if (!run) throw new AppError(404, "not_found");
    return run;
  });

  /** Server-sent events from `after` on: stored events are replayed, then the live ones follow. */
  app.get("/api/research/:id/events", async (request, reply) => {
    const user = requireUser(request);
    const id = (request.params as { id: string }).id;
    const run = await getRun(ctx, user.id, id);
    if (!run) throw new AppError(404, "not_found");
    const after = Math.max(0, Math.trunc(Number((request.query as { after?: string } | undefined)?.after) || 0));

    const stream = openStream(reply, () => stop());
    let last = after;
    let live = false;
    let closed = false;
    const queued: StoredEvent[] = [];
    let off = () => {};
    const stop = () => {
      if (closed) return;
      closed = true;
      off();
      queued.length = 0;
      stream.end();
    };
    const send = (event: StoredEvent) => {
      if (closed || event.seq <= last) return;
      last = event.seq;
      stream.send(event);
      if (event.type === "done") stop();
    };
    off = subscribe(id, (event) => (live ? send(event) : queued.push(event)));
    try {
      for (const event of await listEvents(ctx, user.id, id, after)) send(event);
      live = true;
      for (const event of queued.splice(0)) send(event);
      // Nothing more will be written for a run that is over.
      if (!closed && !isActive(id)) stop();
    } catch {
      stop();
    }
  });

  app.post("/api/research/:id/cancel", async (request) => {
    const user = requireUser(request);
    const id = (request.params as { id: string }).id;
    const run = await getRun(ctx, user.id, id);
    if (!run) throw new AppError(404, "not_found");
    if (run.status === "running" && !(await cancelResearch(id))) {
      // This process has no job for the run (the server restarted): mark it cancelled.
      await finishRun(ctx, { id, userId: user.id }, "cancelled");
    }
    return { ok: true };
  });

  app.get("/api/research/:id/export", async (request, reply) => {
    const user = requireUser(request);
    const id = (request.params as { id: string }).id;
    const run = await getRun(ctx, user.id, id);
    if (!run) throw new AppError(404, "not_found");
    if (!run.report) throw new AppError(409, "not_ready");
    const format = (request.query as { format?: string } | undefined)?.format === "pdf" ? "pdf" : "md";
    const name = exportFileName(run, format);
    reply.header("content-disposition", `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    if (format === "md") return reply.type("text/markdown; charset=utf-8").send(exportMarkdown(run));
    return reply.type("application/pdf").send(await exportPdf(ctx.config, run));
  });

  app.delete("/api/research/:id", async (request) => {
    const user = requireUser(request);
    const id = (request.params as { id: string }).id;
    const run = await getRun(ctx, user.id, id);
    if (!run) throw new AppError(404, "not_found");
    await stopForDelete(id);
    await deleteRun(ctx, user.id, id);
    return { ok: true };
  });
}
