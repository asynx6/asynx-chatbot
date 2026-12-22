import { createServer, type Server } from "node:http";
import { chmod, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_LIMITS, runSandboxed, type SandboxLimits } from "./sandbox.js";

const requestSchema = z.object({ workspaceId: z.uuid(), command: z.string().min(1).max(20_000) });
const MAX_CONCURRENT = 4;

/**
 * The runner is a separate process without database access or secrets.
 * It listens on a private Unix socket and only accepts workspace ids, never paths.
 */
export async function startRunner(
  socketPath: string,
  workspacesDir: string,
  limits: SandboxLimits = DEFAULT_LIMITS,
): Promise<Server> {
  await mkdir(path.dirname(socketPath), { recursive: true, mode: 0o700 });
  await rm(socketPath, { force: true });
  let active = 0;

  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 100_000) req.destroy();
    });
    req.on("end", () => {
      void (async () => {
        let input: z.infer<typeof requestSchema>;
        try {
          input = requestSchema.parse(JSON.parse(body));
        } catch {
          res.writeHead(400).end();
          return;
        }
        if (active >= MAX_CONCURRENT) {
          res.writeHead(429).end();
          return;
        }
        active++;
        const abort = new AbortController();
        res.on("close", () => abort.abort());
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        res.flushHeaders();
        try {
          await runSandboxed(
            path.resolve(workspacesDir, input.workspaceId),
            input.command,
            (event) => res.write(`${JSON.stringify(event)}\n`),
            abort.signal,
            limits,
          );
        } catch (error) {
          console.error("sandbox failure", error);
          res.write(`${JSON.stringify({ type: "error", code: "sandbox_unavailable" })}\n`);
        } finally {
          active--;
          res.end();
        }
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  await chmod(socketPath, 0o600);
  return server;
}
