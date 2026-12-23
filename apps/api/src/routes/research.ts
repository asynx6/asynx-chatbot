import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { openStream, requireUser, type Context } from "../context.js";
import { AppError } from "../errors.js";
import { describe } from "../errors-text.js";
import { research } from "../research.js";

const schema = z.object({
  query: z.string().min(1).max(500),
  /** Without a connected model the brief lists what each source says. */
  provider: z.object({ name: z.string().max(100), baseUrl: z.url().max(500), apiKey: z.string().max(500) }).optional(),
  model: z.string().max(200).optional(),
});

export async function researchRoutes(app: FastifyInstance, ctx: Context) {
  app.post("/api/research", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    requireUser(request);
    const { query, provider, model } = schema.parse(request.body);
    if (ctx.config.browserEngine === "off") throw new AppError(409, "search_not_configured");
    const abort = new AbortController();
    const stream = openStream(reply, () => abort.abort());
    try {
      await research(ctx, query, provider && model ? { provider: { baseUrl: provider.baseUrl, apiKey: provider.apiKey }, model } : undefined,
        (event) => stream.send(event), abort.signal);
      stream.send({ type: "done" });
    } catch (error) {
      if (!abort.signal.aborted) {
        if (!(error instanceof AppError)) request.log.warn(error);
        stream.send({ type: "error", message: error instanceof AppError ? describe(error.code, provider?.name ?? "Search")
          : error instanceof Error ? error.message.slice(0, 400) : "The search failed." });
      }
    } finally {
      stream.end();
    }
  });
}
