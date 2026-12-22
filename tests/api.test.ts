import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Conversation, Message, Provider, StreamEvent } from "../packages/shared/src/index.js";
import { client, fakeProvider, hangingReply, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

let server: Awaited<ReturnType<typeof testServer>>;
let fake: FakeProvider;
let alice: ReturnType<typeof client>;
let bob: ReturnType<typeof client>;
let provider: Provider;
let cookieHeader: string;

beforeAll(async () => {
  server = await testServer();
  fake = await fakeProvider();
  alice = client(server.base);
  bob = client(server.base);
  cookieHeader = await alice.register("alice@example.com");
  await bob.register("bob@example.com");
  provider = await alice.json<Provider>("POST", "/api/providers",
    { name: "Test", kind: "openai", baseUrl: fake.url, apiKey: "sk-test-1234567890", defaultModel: "model-a" });
});
afterAll(async () => {
  await fake.close();
  await server.close();
});

const newConversation = () => alice.json<Conversation>("POST", "/api/conversations", {});
const runBody = (extra: Record<string, unknown>) => ({ providerId: provider.id, model: "model-a", ...extra });
const thread = (id: string) => alice.json<{ messages: Message[]; conversation: Conversation }>("GET", `/api/conversations/${id}`);

describe("authentication and request safety", () => {
  it("issues an HttpOnly, SameSite=Strict session cookie", () => {
    expect(cookieHeader).toContain("HttpOnly");
    expect(cookieHeader).toContain("SameSite=Strict");
  });

  it("rejects anonymous access and wrong passwords", async () => {
    const anonymous = client(server.base);
    expect((await anonymous.request("GET", "/api/conversations")).status).toBe(401);
    const response = await anonymous.request("POST", "/api/auth/login", { email: "alice@example.com", password: "nope" });
    expect(await response.json()).toEqual({ code: "invalid_credentials" });
  });

  it("rejects cross-site and header-less writes", async () => {
    const foreign = await alice.request("POST", "/api/conversations", {}, { origin: "https://evil.example" });
    expect(foreign.status).toBe(403);
    const plain = await alice.request("POST", "/api/conversations", {}, { "x-requested-with": "" });
    expect(plain.status).toBe(403);
  });

  it("sets security headers", async () => {
    const response = await alice.request("GET", "/api/health");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("persists only the two supported languages", async () => {
    expect(await alice.json("PATCH", "/api/settings", { language: "id" })).toMatchObject({ language: "id", theme: "dark" });
    expect((await alice.request("PATCH", "/api/settings", { language: "fr" })).status).toBe(400);
  });
});

describe("cookie-less sessions", () => {
  const body = { email: "header@example.com", password: "correct horse battery" };
  const me = (base: string, token: string) => fetch(`${base}/api/me`, { headers: { "x-session-token": token } });

  it("neither issues nor accepts header tokens by default", async () => {
    const response = await client(server.base).request("POST", "/api/auth/register", body);
    expect(await response.json()).not.toHaveProperty("sessionToken");
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!;
    expect((await me(server.base, cookie)).status).toBe(401);
  });

  it("works without cookies when enabled, until sign-out", async () => {
    const embedded = await testServer({ SESSION_HEADER: "true" });
    try {
      const response = await client(embedded.base).request("POST", "/api/auth/register", { ...body, email: "embedded@example.com" });
      const { sessionToken } = (await response.json()) as { sessionToken: string };
      expect((await me(embedded.base, sessionToken)).status).toBe(200);
      await client(embedded.base).request("POST", "/api/auth/logout", undefined, { "x-session-token": sessionToken });
      expect((await me(embedded.base, sessionToken)).status).toBe(401);
    } finally {
      await embedded.close();
    }
  });
});

describe("providers", () => {
  it("never returns or stores the plaintext key", async () => {
    const list = await (await alice.request("GET", "/api/providers")).text();
    expect(list).not.toContain("sk-test");
    expect(list).toContain("…7890");
    const [row] = await server.db.query<{ key_ciphertext: string }>("SELECT key_ciphertext FROM providers WHERE id = $1", [provider.id]);
    expect(row!.key_ciphertext).not.toContain("sk-test");
  });

  it("lists models using the stored key", async () => {
    expect(await alice.json("GET", `/api/providers/${provider.id}/models`)).toEqual({ models: ["model-a", "model-b"] });
    expect(fake.requests.at(-1)!.headers.authorization).toBe("Bearer sk-test-1234567890");
  });

  it("will not move a stored key to another origin", async () => {
    const response = await alice.request("PUT", `/api/providers/${provider.id}`,
      { name: "Test", kind: "openai", baseUrl: "https://attacker.example/v1", apiKey: "" });
    expect(await response.json()).toEqual({ code: "key_required_for_new_url" });
  });

  it("isolates providers between users", async () => {
    expect(await bob.json("GET", "/api/providers")).toEqual([]);
    expect((await bob.request("GET", `/api/providers/${provider.id}/models`)).status).toBe(404);
    expect((await bob.request("DELETE", `/api/providers/${provider.id}`)).status).toBe(404);
  });
});

describe("chat", () => {
  it("streams, persists, records usage and regenerates", async () => {
    const { id } = await newConversation();
    fake.replies.push(textReply("Hello there"));
    const events = await readEvents<StreamEvent>(await alice.request("POST", `/api/conversations/${id}/runs`, runBody({ content: "Say hello" })));
    expect(events.map((e) => e.type)).toEqual(["message.started", "message.delta", "message.completed"]);

    let data = await thread(id);
    expect(data.conversation.title).toBe("Say hello");
    expect(data.messages[1]).toMatchObject({ content: "Hello there", status: "complete", inputTokens: 7, outputTokens: 3 });

    fake.replies.push(textReply("Second answer"));
    await readEvents(await alice.request("POST", `/api/conversations/${id}/runs`, runBody({})));
    data = await thread(id);
    expect(data.messages.map((m) => m.content)).toEqual(["Say hello", "Second answer"]);

    const usage = await alice.json<{ requests: number }[]>("GET", "/api/usage");
    expect(usage[0]!.requests).toBeGreaterThanOrEqual(2);
    expect(await (await alice.request("GET", `/api/conversations/${id}/export`)).text()).toContain("Second answer");

    fake.replies.push(textReply("Edited answer"));
    await readEvents(await alice.request("POST", `/api/conversations/${id}/runs`,
      runBody({ content: "Say goodbye", editMessageId: data.messages[0]!.id })));
    expect((await thread(id)).messages.map((m) => m.content)).toEqual(["Say goodbye", "Edited answer"]);
  });

  it("keeps partial output when stopped", async () => {
    const { id } = await newConversation();
    fake.replies.push(hangingReply);
    await readEvents<StreamEvent>(await alice.request("POST", `/api/conversations/${id}/runs`, runBody({ content: "Long task" })),
      async (event) => {
        if (event.type !== "message.delta") return;
        const second = await alice.request("POST", `/api/conversations/${id}/runs`, runBody({ content: "again" }));
        expect(await second.json()).toEqual({ code: "conversation_busy" });
        await alice.json("POST", `/api/conversations/${id}/stop`);
      });
    expect((await thread(id)).messages[1]).toMatchObject({ content: "partial", status: "interrupted" });
  });

  it("reports provider failures without leaking upstream details", async () => {
    const { id } = await newConversation();
    fake.replies.push((res) => res.writeHead(401).end("key sk-test-1234567890 is bad"));
    await readEvents(await alice.request("POST", `/api/conversations/${id}/runs`, runBody({ content: "Hi" })));
    const message = (await thread(id)).messages[1]!;
    expect(message).toMatchObject({ status: "error", error: "provider_auth" });
    expect(JSON.stringify(message)).not.toContain("sk-test");
  });

  it("supports the Anthropic wire format", async () => {
    const anthropic = await alice.json<Provider>("POST", "/api/providers",
      { name: "A", kind: "anthropic", baseUrl: fake.url, apiKey: "ak-0000000000" });
    const { id } = await newConversation();
    fake.replies.push((res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of [
        { type: "message_start", message: { usage: { input_tokens: 5 } } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Bonjour" } },
        { type: "message_delta", usage: { output_tokens: 2 } },
        { type: "message_stop" },
      ]) res.write(`data: ${JSON.stringify(event)}\n\n`);
      res.end();
    });
    await readEvents(await alice.request("POST", `/api/conversations/${id}/runs`,
      { providerId: anthropic.id, model: "m", content: "Hi" }));
    expect((await thread(id)).messages[1]).toMatchObject({ content: "Bonjour", status: "complete", inputTokens: 5, outputTokens: 2 });
    expect(fake.requests.at(-1)!.headers["x-api-key"]).toBe("ak-0000000000");
  });
});

describe("agent", () => {
  const agent = async (policy: string, approve: boolean) => {
    const { id } = await newConversation();
    fake.replies.push(toolReply("run_command", { command: "echo built > out.txt && cat out.txt" }), textReply("Done."));
    const events = await readEvents<StreamEvent>(
      await alice.request("POST", `/api/conversations/${id}/runs`, runBody({ content: "Build", mode: "agent", policy })),
      async (event) => {
        if (event.type === "tool.updated" && event.step.status === "pending_approval") {
          const foreign = await bob.request("POST", `/api/conversations/${id}/approvals/${event.step.id}`, { approved: true });
          expect(foreign.status).toBe(404);
          await alice.json("POST", `/api/conversations/${id}/approvals/${event.step.id}`, { approved: approve });
        }
      });
    const files = await alice.json<{ path: string }[]>("GET", `/api/conversations/${id}/files`);
    return { id, events, files, message: (await thread(id)).messages[1]! };
  };

  it("runs an approved command in the sandbox and checkpoints first", async () => {
    const { id, files, message, events } = await agent("ask", true);
    expect(message.steps[0]).toMatchObject({ status: "done", output: expect.stringContaining("built") });
    expect(events.some((e) => e.type === "tool.output")).toBe(true);
    expect(files.map((f) => f.path)).toEqual(["out.txt"]);

    const [checkpoint] = await alice.json<{ id: string }[]>("GET", `/api/conversations/${id}/checkpoints`);
    const url = `/api/conversations/${id}/checkpoints/${checkpoint!.id}`;
    expect(await alice.json("GET", `${url}/diff`)).toMatchObject([{ path: "out.txt", change: "added" }]);
    await alice.json("POST", `${url}/restore`);
    expect(await alice.json("GET", `/api/conversations/${id}/files`)).toEqual([]);
  });

  it("does nothing when the user denies", async () => {
    const { files, message } = await agent("ask", false);
    expect(message.steps[0]!.status).toBe("denied");
    expect(files).toEqual([]);
  });

  it("does not offer mutating tools in read-only mode", async () => {
    const { files, message } = await agent("readonly", true);
    expect(message.steps[0]!.status).toBe("error");
    expect(files).toEqual([]);
    const offered = fake.requests.at(-1)!.body.tools as { function: { name: string } }[];
    expect(offered.map((t) => t.function.name)).toEqual(["list_files", "read_file", "open_url"]);
  });
});

describe("workspace routes", () => {
  it("handles files, the terminal and cross-user access", async () => {
    const { id } = await newConversation();
    const base = `/api/conversations/${id}`;
    await alice.json("PUT", `${base}/file`, { path: "notes/a.md", content: "# Title" });
    expect(await alice.json("GET", `${base}/file?path=notes%2Fa.md`)).toMatchObject({ content: "# Title", binary: false });
    expect((await alice.request("GET", `${base}/file?path=..%2F..%2Fmaster.key`)).status).toBe(400);

    const events = await readEvents<{ type: string; chunk?: string }>(
      await alice.request("POST", `${base}/commands`, { command: "cat notes/a.md" }));
    expect(events).toEqual([{ type: "output", chunk: "# Title" }, expect.objectContaining({ type: "exit", exitCode: 0 })]);

    for (const [method, url, body] of [
      ["GET", base], ["GET", `${base}/files`], ["GET", `${base}/file?path=notes%2Fa.md`], ["GET", `${base}/export`],
      ["PUT", `${base}/file`, { path: "x", content: "" }], ["POST", `${base}/commands`, { command: "id" }],
      ["POST", `${base}/stop`], ["DELETE", base],
    ] as const) {
      expect((await bob.request(method, url, body)).status, `${method} ${url}`).toBe(404);
    }
    expect(await bob.json("GET", "/api/conversations?q=Title")).toEqual([]);
    await alice.json("DELETE", base);
    expect((await alice.request("GET", base)).status).toBe(404);
  });

  it("invalidates the session on logout and deletes the account", async () => {
    const carol = client(server.base);
    await carol.register("carol@example.com");
    expect((await carol.request("DELETE", "/api/account", { password: "wrong" })).status).toBe(403);
    await carol.json("DELETE", "/api/account", { password: "correct horse battery" });
    expect((await carol.request("GET", "/api/me")).status).toBe(401);
  });
});
