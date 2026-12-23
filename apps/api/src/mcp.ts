/** Connects to the user's MCP servers and exposes their tools to the model. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import { createFetch } from "./ssrf.js";

export const mcpServerSchema = z.object({
  id: z.string().max(100),
  name: z.string().min(1).max(60),
  type: z.enum(["http", "stdio"]),
  url: z.string().max(500).default(""),
  /** One "Name: value" per line. */
  headers: z.string().max(4000).default(""),
  command: z.string().max(500).default(""),
  /** One argument per line. */
  args: z.string().max(4000).default(""),
  /** One "NAME=value" per line. */
  env: z.string().max(4000).default(""),
  autoApprove: z.boolean().default(false),
});
export type McpServer = z.infer<typeof mcpServerSchema>;

export interface McpTool { name: string; server: McpServer; tool: string; description: string; parameters: object }
export interface McpSession {
  tools: McpTool[];
  errors: { server: string; message: string }[];
  call: (tool: McpTool, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ output: string; failed: boolean }>;
  close: () => Promise<void>;
}

const lines = (value: string) => value.split("\n").map((l) => l.trim()).filter(Boolean);
const pairs = (value: string, separator: string) => Object.fromEntries(lines(value)
  .filter((l) => l.indexOf(separator) > 0)
  .map((l) => [l.slice(0, l.indexOf(separator)).trim(), l.slice(l.indexOf(separator) + 1).trim()]));

async function connect(config: Config, server: McpServer): Promise<Client> {
  const client = new Client({ name: "asynxchat", version: "1.0.0" });
  if (server.type === "stdio") {
    if (!config.allowStdioMcp) throw new Error("Command servers are disabled on this server. Use `npm run start:local`, or set ALLOW_STDIO_MCP=true.");
    const windows = process.platform === "win32";
    if (!server.command) throw new Error("Enter a command.");
    // On Windows, npx and friends are .cmd files that need a shell.
    const transport = new StdioClientTransport({
      command: windows ? "cmd" : server.command,
      args: windows ? ["/c", server.command, ...lines(server.args)] : lines(server.args),
      env: { ...getDefaultEnvironment(), ...pairs(server.env, "=") },
      stderr: "ignore",
    });
    await client.connect(transport, { timeout: 90_000 });
    return client;
  }
  if (!URL.canParse(server.url) || !/^https?:$/.test(new URL(server.url).protocol)) throw new Error("Enter an http(s) URL.");
  const safe = createFetch(config.allowPrivateProviderUrls || config.terminalMode === "host");
  const options = { requestInit: { headers: pairs(server.headers, ":") }, fetch: (url: string | URL, init?: RequestInit) => safe(String(url), init as never) as unknown as Promise<Response> };
  const transport = new URL(server.url).pathname.endsWith("/sse")
    ? new SSEClientTransport(new URL(server.url), options)
    : new StreamableHTTPClientTransport(new URL(server.url), options);
  await client.connect(transport, { timeout: 30_000 });
  return client;
}

const explain = (error: unknown) => (error instanceof AppError ? error.code : (error as Error).message).slice(0, 300);

export async function openMcp(config: Config, servers: McpServer[]): Promise<McpSession> {
  const clients = new Map<string, Client>();
  const tools: McpTool[] = [];
  const errors: McpSession["errors"] = [];
  const names = new Set<string>();
  await Promise.all(servers.map(async (server) => {
    try {
      const client = await connect(config, server);
      clients.set(server.id, client);
      const listed = await client.listTools(undefined, { timeout: 30_000 });
      for (const tool of listed.tools.slice(0, 100)) {
        let name = `mcp_${server.name}_${tool.name}`.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 64);
        while (names.has(name)) name = `${name.slice(0, 60)}_${names.size}`;
        names.add(name);
        tools.push({ name, server, tool: tool.name, description: (tool.description ?? tool.name).slice(0, 1024), parameters: tool.inputSchema });
      }
    } catch (error) {
      errors.push({ server: server.name, message: explain(error) });
    }
  }));
  return {
    tools,
    errors,
    async call(tool, args, signal) {
      try {
        const result = await clients.get(tool.server.id)!.callTool({ name: tool.tool, arguments: args }, undefined, { signal, timeout: 120_000 });
        const content = (result.content ?? []) as { type: string; text?: string }[];
        const output = content.map((c) => (c.type === "text" ? c.text : `[${c.type} content]`)).join("\n") || JSON.stringify(result.structuredContent ?? {});
        return { output: output.slice(0, 30_000), failed: result.isError === true };
      } catch (error) {
        signal.throwIfAborted();
        return { output: explain(error), failed: true };
      }
    },
    async close() {
      await Promise.all([...clients.values()].map((c) => c.close().catch(() => {})));
    },
  };
}
