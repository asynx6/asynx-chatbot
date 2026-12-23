import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ensureWorkspace, requireUser, type Context } from "../context.js";
import { AppError } from "../errors.js";
import { execute } from "../shell.js";

export async function terminalRoutes(app: FastifyInstance, ctx: Context) {
  const busy = new Set<string>();
  /** Where each user's last command ended, so that `cd` carries over to the next one. */
  const directories = new Map<string, string>();
  app.post("/api/terminal", async (request, reply) => {
    const user = requireUser(request);
    const { command } = z.object({ command: z.string().min(1).max(10_000) }).parse(request.body);
    if (busy.has(user.id)) throw new AppError(409, "terminal_busy");
    busy.add(user.id);
    const abort = new AbortController();
    reply.raw.on("close", () => abort.abort());
    try {
      const workspace = await ensureWorkspace(ctx, user.id);
      const result = await execute(ctx.config, user.id, workspace, command, abort.signal, directories.get(user.id));
      if (result.cwd) directories.set(user.id, result.cwd);
      return result;
    } finally {
      busy.delete(user.id);
    }
  });
}
