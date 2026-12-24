import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildApp } from "../apps/api/src/app.js";
import { loadConfig } from "../apps/api/src/config.js";
import { openDb } from "../apps/api/src/db.js";
import type { SafeFetch } from "../apps/api/src/ssrf.js";
import { startRunner } from "../apps/runner/src/server.js";

export type Reply = (res: ServerResponse, body: Record<string, unknown>) => void;

/** Stand-in for a model provider. Used by tests only. */
export interface FakeProvider {
  url: string;
  requests: { path: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> }[];
  /** Replies consumed in order by chat requests; each receives the parsed request body. */
  replies: Reply[];
  /** Replies chosen by prompt content (first matching rule wins) before the queue; never consumed. */
  routes: { match: RegExp; reply: Reply }[];
  /** Routes tried after `routes` and before the queue; used for optional side checks a test does not care about. */
  fallback: { match: RegExp; reply: Reply }[];
  close: () => Promise<void>;
}

const sse = (res: ServerResponse, events: unknown[], done = true) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) res.write(`data: ${JSON.stringify(event)}\n\n`);
  if (done) res.end("data: [DONE]\n\n");
};

export const textReply = (text: string) => (res: ServerResponse) =>
  sse(res, [
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 3 } },
  ]);

export const toolReply = (name: string, args: Record<string, unknown>) => (res: ServerResponse) =>
  sse(res, [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name, arguments: JSON.stringify(args) } }] } }] },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
  ]);

/** A reply without a usage report: the token count has to be estimated from its length. */
export const plainReply = (text: string) => (res: ServerResponse) =>
  sse(res, [
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
  ]);

/** Sends one token and then stays open until the client disconnects. */
export const hangingReply = (res: ServerResponse) => sse(res, [{ choices: [{ delta: { content: "partial" } }] }], false);

export async function fakeProvider(): Promise<FakeProvider> {
  const fake: Omit<FakeProvider, "url" | "close"> = { requests: [], replies: [], routes: [], fallback: [] };
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      fake.requests.push({ path: req.url!, headers: req.headers, body });
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "model-b" }, { id: "model-a" }] }));
        return;
      }
      const prompt = JSON.stringify(body);
      const reply = fake.routes.find((route) => route.match.test(prompt))?.reply
        ?? fake.fallback.find((route) => route.match.test(prompt))?.reply ?? fake.replies.shift();
      if (reply) reply(res, body);
      else res.writeHead(500).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return Object.assign(fake, {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  });
}

export async function testServer(env: Record<string, string> = {}, options: { web?: SafeFetch } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "asx-test-"));
  // There is no sandbox on Windows, so tests there run in host mode.
  const platform: Record<string, string> = process.platform === "win32" ? { TERMINAL_MODE: "host" } : {};
  const config = loadConfig({ DATA_DIR: dataDir, ALLOW_PRIVATE_PROVIDER_URLS: "true", ...platform, ...env });
  const runner = config.terminalMode === "host" ? undefined
    : await startRunner(config.runnerSocket, path.join(dataDir, "workspaces"), { timeoutMs: 4_000, maxOutputBytes: 10_000 });
  const db = await openDb(process.env.TEST_DATABASE_URL, undefined);
  const app = await buildApp(config, { db, ...options });
  const base = await app.listen({ port: 0, host: "127.0.0.1" });
  return {
    base,
    config,
    db,
    close: async () => {
      await app.close();
      await db.close();
      runner?.close();
      await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

/** Minimal cookie-aware API client. */
export function client(base: string) {
  let cookie = "";
  const request = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: {
        "x-requested-with": "asynxchat",
        ...(cookie && { cookie }),
        ...(body !== undefined && { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    return response;
  };
  return {
    request,
    json: async <T = Record<string, unknown>>(method: string, url: string, body?: unknown) => {
      const response = await request(method, url, body);
      if (!response.ok) throw new Error(`${method} ${url} -> ${response.status} ${await response.text()}`);
      return (await response.json()) as T;
    },
    session: () => request("POST", "/api/session", {}),
  };
}

/** Reads an SSE response, calling `onEvent` as frames arrive. */
export async function readEvents<T>(response: Response, onEvent?: (event: T) => void | Promise<void>): Promise<T[]> {
  if (!response.ok) throw new Error(`stream failed: ${response.status} ${await response.text()}`);
  const events: T[] = [];
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of response.body!) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop()!;
    for (const frame of frames.filter((f) => f.startsWith("data: "))) {
      const event = JSON.parse(frame.slice(6)) as T;
      events.push(event);
      await onEvent?.(event);
    }
  }
  return events;
}
