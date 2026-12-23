import { randomUUID } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import { chmod, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { PassThrough } from "node:stream";
import { z } from "zod";
import { DEFAULT_LIMITS, runSandboxed, type SandboxLimits } from "./sandbox.js";
import { terminalCommand } from "./terminal.js";
import type { CommandEvent } from "../../../packages/shared/src/index.js";

const workspaceId = z.uuid();
const size = { cols: z.number().int().min(2).max(500), rows: z.number().int().min(2).max(300) };
const schemas = {
  "/run": z.object({ workspaceId, command: z.string().min(1).max(20_000) }),
  "/extract": z.object({ workspaceId, path: z.string().min(1).max(500).refine((p) => !p.split("/").includes("..") && !p.startsWith("/") && !p.includes("\0")) }),
  "/terminals": z.object({ workspaceId, ...size }),
  "/terminals/input": z.object({
    workspaceId, terminalId: z.uuid(), data: z.string().max(20_000).optional(),
    cols: size.cols.optional(), rows: size.rows.optional(),
  }),
};
const MAX_CONCURRENT = 4;
const MAX_TERMINALS = 8;
const MAX_TERMINALS_PER_WORKSPACE = 2;
const TERMINAL_LIMITS = { timeoutMs: 60 * 60_000, maxOutputBytes: 20 * 1024 * 1024 };
const TERMINAL_IDLE_MS = 15 * 60_000;

interface Terminal {
  workspaceId: string;
  stdin: PassThrough;
  touch: () => void;
}

/**
 * The runner is a separate process without database access or secrets.
 * It listens on a private Unix socket and only accepts workspace ids, never paths to them.
 */
export async function startRunner(
  socketPath: string,
  workspacesDir: string,
  limits: SandboxLimits = DEFAULT_LIMITS,
): Promise<Server> {
  await mkdir(path.dirname(socketPath), { recursive: true, mode: 0o700 });
  await rm(socketPath, { force: true });
  const toolsDir = path.resolve("dist/tools");
  // Each user's installed skills, next to the workspaces.
  const skillsOf = (workspaceId: string) => path.join(workspacesDir, "..", "skills", workspaceId);
  const terminals = new Map<string, Terminal>();
  let active = 0;

  async function execute(res: ServerResponse, workspace: string, command: string, options: {
    limits: SandboxLimits; signal: AbortSignal; stdin?: PassThrough; toolsDir?: string; skillsDir?: string;
  }) {
    const send = (event: CommandEvent) => void res.write(`${JSON.stringify(event)}\n`);
    try {
      await runSandboxed(path.resolve(workspacesDir, workspace), command, send, options.signal, options.limits, options);
    } catch (error) {
      console.error("sandbox failure", error);
      send({ type: "error", code: "sandbox_unavailable" });
    } finally {
      res.end();
    }
  }

  const begin = (res: ServerResponse) => {
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.flushHeaders();
    return abort;
  };

  async function handle(url: string, body: string, res: ServerResponse) {
    const schema = schemas[url as keyof typeof schemas];
    if (!schema) return void res.writeHead(404).end();
    let input: unknown;
    try {
      input = schema.parse(JSON.parse(body));
    } catch {
      return void res.writeHead(400).end();
    }

    if (url === "/terminals/input") {
      const { terminalId, workspaceId: owner, data, cols, rows } = input as z.infer<(typeof schemas)["/terminals/input"]>;
      const terminal = terminals.get(terminalId);
      if (!terminal || terminal.workspaceId !== owner) return void res.writeHead(404).end();
      terminal.touch();
      if (cols && rows) terminal.stdin.write(`${JSON.stringify({ r: [cols, rows] })}\n`);
      if (data) terminal.stdin.write(`${JSON.stringify({ i: data })}\n`);
      return void res.writeHead(204).end();
    }

    if (url === "/terminals") {
      const { workspaceId: owner, cols, rows } = input as z.infer<(typeof schemas)["/terminals"]>;
      const open = [...terminals.values()].filter((t) => t.workspaceId === owner).length;
      if (terminals.size >= MAX_TERMINALS || open >= MAX_TERMINALS_PER_WORKSPACE) return void res.writeHead(429).end();
      const abort = begin(res);
      const id = randomUUID();
      const stdin = new PassThrough();
      let idle = setTimeout(() => abort.abort(), TERMINAL_IDLE_MS);
      const touch = () => { clearTimeout(idle); idle = setTimeout(() => abort.abort(), TERMINAL_IDLE_MS); };
      terminals.set(id, { workspaceId: owner, stdin, touch });
      res.write(`${JSON.stringify({ type: "ready", terminalId: id })}\n`);
      try {
        await execute(res, owner, terminalCommand(cols, rows), { limits: TERMINAL_LIMITS, signal: abort.signal, stdin, skillsDir: skillsOf(owner) });
      } finally {
        clearTimeout(idle);
        terminals.delete(id);
      }
      return;
    }

    if (active >= MAX_CONCURRENT) return void res.writeHead(429).end();
    active++;
    const abort = begin(res);
    try {
      if (url === "/extract") {
        const { workspaceId: owner, path: file } = input as z.infer<(typeof schemas)["/extract"]>;
        const quoted = `'${`/workspace/${file}`.replaceAll("'", `'\\''`)}'`;
        await execute(res, owner, `exec node /opt/tools/extract.mjs ${quoted}`,
          { limits: { timeoutMs: 30_000, maxOutputBytes: 1_000_000 }, signal: abort.signal, toolsDir });
      } else {
        const { workspaceId: owner, command } = input as z.infer<(typeof schemas)["/run"]>;
        await execute(res, owner, command, { limits, signal: abort.signal, skillsDir: skillsOf(owner) });
      }
    } finally {
      active--;
    }
  }

  const server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 100_000) req.destroy();
    });
    req.on("end", () => void handle(req.url ?? "", body, res));
  });

  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  await chmod(socketPath, 0o600);
  return server;
}
