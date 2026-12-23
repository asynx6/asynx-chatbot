import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser, type Context } from "../context.js";
import { AppError } from "../errors.js";
import { sandbox } from "../tools.js";

export async function terminalRoutes(app: FastifyInstance, ctx: Context) {
  const busy = new Set<string>();
  app.post("/api/terminal", async (request, reply) => {
    const user = requireUser(request);
    const { command } = z.object({ command: z.string().min(1).max(10_000) }).parse(request.body);
    if (busy.has(user.id)) throw new AppError(409, "terminal_busy");
    busy.add(user.id);
    const abort = new AbortController();
    reply.raw.on("close", () => abort.abort());
    try {
      return await sandbox(ctx, user.id, command, abort.signal);
    } finally {
      busy.delete(user.id);
    }
  });
}
