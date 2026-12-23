import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

type Event = { type: string; delta?: string; status?: string; label?: string; runId?: string; callId?: string; message?: string };

let server: Awaited<ReturnType<typeof testServer>>;
let provider: FakeProvider;

beforeAll(async () => {
  server = await testServer();
  provider = await fakeProvider();
});
afterAll(async () => {
  await provider.close();
  await server.close();
});

const browser = async () => {
  const api = client(server.base);
  expect((await api.session()).ok).toBe(true);
  return api;
};

const run = (patch: Record<string, unknown> = {}) => ({
  provider: { name: "Test", baseUrl: provider.url, apiKey: "sk-test" },
  model: "model-a", system: "Be brief.", messages: [{ role: "user", content: "hi" }],
  temperature: 0.5, maxTokens: 256, stream: true, capabilities: [],
  permissions: { fileRead: "allow", fileWrite: "ask", network: "ask", terminal: "ask" },
  ...patch,
});

const b64 = (text: string) => Buffer.from(text).toString("base64");

describe("accounts and saved state", () => {
  it("requires a session and the request header", async () => {
    const api = client(server.base);
    expect((await api.request("GET", "/api/state")).status).toBe(401);
    expect((await fetch(`${server.base}/api/session`, { method: "POST" })).status).toBe(403);
  });

  it("keeps each browser's data private and encrypted", async () => {
    const one = await browser();
    const two = await browser();
    await one.json("PUT", "/api/state/settings", { providers: [{ apiKey: "sk-very-secret" }] });
    await one.json("PUT", "/api/files", { name: "mine.txt", data: b64("private") });
    expect(await one.json("GET", "/api/state")).toEqual({ settings: { providers: [{ apiKey: "sk-very-secret" }] } });
    expect(await two.json("GET", "/api/state")).toEqual({});
    expect(await two.json("GET", "/api/files")).toEqual([]);
    const rows = await server.db.query<{ value: string }>("SELECT value FROM user_state");
    expect(JSON.stringify(rows)).not.toContain("sk-very-secret");
  });

  it("rejects unknown state documents", async () => {
    expect((await (await browser()).request("PUT", "/api/state/other", {})).status).toBe(400);
  });
});

describe("files and terminal", () => {
  it("writes, lists, renames and deletes, without leaving the workspace", async () => {
    const api = await browser();
    await api.json("PUT", "/api/files", { name: "a.txt", data: b64("one"), modified: 1_700_000_000_000 });
    expect(await api.json("GET", "/api/files")).toEqual([{ name: "a.txt", size: 3, type: "text/plain", modified: 1_700_000_000_000, content: "one" }]);
    await api.json("POST", "/api/files/rename", { from: "a.txt", to: "b.md" });
    expect((await api.json<unknown[]>("GET", "/api/files"))).toMatchObject([{ name: "b.md", type: "text/markdown" }]);
    for (const name of ["../x", "/etc/passwd", "a/../../x"]) {
      expect((await api.request("PUT", "/api/files", { name, data: "" })).status).toBe(400);
    }
    await api.json("DELETE", "/api/files?name=b.md");
    expect(await api.json("GET", "/api/files")).toEqual([]);
  });

  it("runs commands in the sandbox on the same files", async () => {
    const api = await browser();
    await api.json("PUT", "/api/files", { name: "in.txt", data: b64("hello") });
    expect(await api.json("POST", "/api/terminal", { command: "cat in.txt; echo; echo made > out.txt" })).toEqual({ output: "hello\n", code: 0, cwd: "/workspace" });
    await api.json("POST", "/api/terminal", { command: "mkdir -p sub && cd sub" });
    expect(await api.json("POST", "/api/terminal", { command: "pwd" })).toMatchObject({ output: "/workspace/sub\n", cwd: "/workspace/sub" });
    expect(await api.json<unknown[]>("GET", "/api/files")).toHaveLength(2);
    expect(await api.json("POST", "/api/terminal", { command: "exit 3" })).toMatchObject({ code: 3 });
  });
});

describe("model runs", () => {
  it("streams the answer and sends the key only to the provider", async () => {
    const api = await browser();
    provider.replies.push(textReply("Hello there"));
    const events = await readEvents<Event>(await api.request("POST", "/api/runs", run()));
    expect(events.filter((e) => e.type === "text").map((e) => e.delta).join("")).toBe("Hello there");
    expect(events.at(-1)).toEqual({ type: "done" });
    expect(provider.requests.at(-1)!.headers.authorization).toBe("Bearer sk-test");
    expect(provider.requests.at(-1)!.body.tools).toBeUndefined();
  });

  it.each([[true, "done"], [false, "error"]])("asks before running a command (approved: %s)", async (approved, status) => {
    const api = await browser();
    provider.replies.push(toolReply("run_command", { command: "echo ran > proof.txt" }), textReply("Finished"));
    const events = await readEvents<Event>(await api.request("POST", "/api/runs", run({ capabilities: ["terminal"] })), async (e) => {
      if (e.type !== "approve") return;
      // Another browser cannot answer for this one.
      expect((await (await browser()).request("POST", `/api/runs/${e.runId}/approve`, { callId: e.callId, approved: true })).status).toBe(404);
      await api.json("POST", `/api/runs/${e.runId}/approve`, { callId: e.callId, approved });
    });
    expect(events.some((e) => e.type === "approve")).toBe(true);
    expect(events.filter((e) => e.type === "stepEnd").map((e) => e.status)).toContain(status);
    expect(await api.json<unknown[]>("GET", "/api/files")).toHaveLength(approved ? 1 : 0);
  });

  it("does not offer tools whose permission is denied", async () => {
    const api = await browser();
    provider.replies.push(textReply("ok"));
    await readEvents(await api.request("POST", "/api/runs", run({
      capabilities: ["files", "terminal"],
      permissions: { fileRead: "allow", fileWrite: "deny", network: "deny", terminal: "deny" },
    })));
    const offered = (provider.requests.at(-1)!.body.tools as { function: { name: string } }[]).map((t) => t.function.name);
    expect(offered).toEqual(["list_files", "read_file"]);
  });

  it("explains provider errors without forwarding the upstream body", async () => {
    const api = await browser();
    provider.replies.push((res) => res.writeHead(401).end("sk-test is wrong"));
    const events = await readEvents<Event>(await api.request("POST", "/api/runs", run()));
    expect(events.at(-1)).toEqual({ type: "error", message: "Test rejected the API key. Check it in Settings > Models." });
  });

  it("tests a provider connection", async () => {
    const api = await browser();
    expect(await api.json("POST", "/api/provider/test", { name: "Test", baseUrl: provider.url, apiKey: "" }))
      .toEqual({ ok: true, message: "Connected — 2 models available" });
  });

  it("refuses research when the browser is turned off", async () => {
    const api = await browser();
    server.config.browserEngine = "off";
    expect((await api.request("POST", "/api/research", { query: "x" })).status).toBe(409);
  });
});
