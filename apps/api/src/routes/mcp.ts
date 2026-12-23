import type { FastifyInstance } from "fastify";
import { requireUser, type Context } from "../context.js";
import { mcpServerSchema, openMcp } from "../mcp.js";

export async function mcpRoutes(app: FastifyInstance, ctx: Context) {
  app.post("/api/mcp/test", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    requireUser(request);
    const server = mcpServerSchema.safeParse(request.body);
    if (!server.success) return { ok: false, message: "Give the server a name, and a URL or command.", tools: [] };
    const session = await openMcp(ctx.config, [server.data]);
    await session.close();
    return session.errors[0]
      ? { ok: false, message: session.errors[0].message, tools: [] }
      : { ok: true, message: `Connected — ${session.tools.length} tools available`, tools: session.tools.map((t) => t.tool) };
  });
}
