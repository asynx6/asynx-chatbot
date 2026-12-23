import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

let server: Awaited<ReturnType<typeof testServer>>;
let provider: FakeProvider;
let url = "";
const http = createServer((req, res) => {
  if (req.headers.authorization !== "Bearer good") return void res.writeHead(401).end();
  const mcp = new McpServer({ name: "http", version: "1.0.0" });
  mcp.registerTool("ping", { description: "Replies pong" }, async () => ({ content: [{ type: "text", text: "pong-over-http" }] }));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  void mcp.connect(transport).then(() => transport.handleRequest(req, res));
});

beforeAll(async () => {
  server = await testServer({ ALLOW_STDIO_MCP: "true" });
  provider = await fakeProvider();
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
});
afterAll(async () => {
  http.closeAllConnections();
  http.close();
  await provider.close();
  await server.close();
});

const stdio = { id: "1", name: "calc", type: "stdio", command: process.execPath, args: fileURLToPath(new URL("fixtures-mcp-server.mjs", import.meta.url)), env: "TEST_TOKEN=abc", autoApprove: false };
const remote = () => ({ id: "2", name: "web", type: "http", url, headers: "Authorization: Bearer good", autoApprove: true });
const run = (mcp: unknown[]) => ({
  provider: { name: "Test", baseUrl: provider.url, apiKey: "sk-test" }, model: "model-a", system: "Be brief.",
  messages: [{ role: "user", content: "add" }], temperature: 0.5, maxTokens: 256, stream: true, capabilities: [], mcp,
  permissions: { fileRead: "allow", fileWrite: "ask", network: "ask", terminal: "ask" },
});
type Event = { type: string; runId: string; callId: string };

describe("MCP servers", () => {
  it("tests command and URL servers", async () => {
    const api = client(server.base);
    await api.session();
    expect(await api.json("POST", "/api/mcp/test", stdio)).toMatchObject({ ok: true, tools: ["add"] });
    expect(await api.json("POST", "/api/mcp/test", remote())).toMatchObject({ ok: true, tools: ["ping"] });
    expect(await api.json("POST", "/api/mcp/test", { ...remote(), headers: "" })).toMatchObject({ ok: false });
  });

  it("lets the model call their tools, asking unless the server is trusted", async () => {
    const api = client(server.base);
    await api.session();
    provider.replies.push(toolReply("mcp_calc_add", { a: 2, b: 3 }), toolReply("mcp_web_ping", {}), textReply("done"));
    let asked = 0;
    await readEvents<Event>(await api.request("POST", "/api/runs", run([stdio, remote()])), async (e) => {
      if (e.type === "approve") {
        asked++;
        await api.json("POST", `/api/runs/${e.runId}/approve`, { callId: e.callId, approved: true });
      }
    });
    expect(asked).toBe(1);
    const sent = JSON.stringify(provider.requests.at(-1)!.body);
    expect(sent).toContain("sum=5 token=abc");
    expect(sent).toContain("pong-over-http");
  });
});
