import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Message, Provider, StreamEvent } from "../packages/shared/src/index.js";
import { client, fakeProvider, hangingReply, readEvents, testServer, textReply, type FakeProvider } from "./helpers.js";

const tag = randomUUID().slice(0, 8);
let server: Awaited<ReturnType<typeof testServer>>;
let fake: FakeProvider;
let user: ReturnType<typeof client>;
let other: ReturnType<typeof client>;

beforeAll(async () => {
  fake = await fakeProvider();
  server = await testServer();
  user = client(server.base);
  other = client(server.base);
  await user.register(`providers-${tag}@example.com`);
  await other.register(`providers-other-${tag}@example.com`);
});
beforeEach(() => { fake.replies.length = 0; fake.requests.length = 0; });
afterAll(async () => {
  await server.close();
  await fake.close();
});

const json = (body: unknown) => (res: ServerResponse) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const events = (...list: unknown[]) => (res: ServerResponse) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(list.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""));
};
const status = (code: number) => (res: ServerResponse) => { res.writeHead(code).end(); };

const base = (extra: Record<string, unknown> = {}) => ({ name: `P-${randomUUID().slice(0, 6)}`, kind: "openai", baseUrl: fake.url, apiKey: "sk-test", ...extra });
const provider = (extra: Record<string, unknown> = {}) => user.json<Provider>("POST", "/api/providers", base(extra));

async function ask(providerId: string, extra: Record<string, unknown> = {}) {
  const { id } = await user.json<{ id: string }>("POST", "/api/conversations", {});
  const response = await user.request("POST", `/api/conversations/${id}/runs`, { content: "hi", providerId, model: "model-a", ...extra });
  const all = await readEvents<StreamEvent>(response);
  const done = all.at(-1)!;
  if (done.type !== "message.completed") throw new Error("run did not complete");
  return { id, message: done.message as Message };
}
const usage = async (name: string) => (await user.json<Record<string, unknown>[]>("GET", "/api/usage")).filter((r) => r.provider === name);

describe("parameters and headers", () => {
  it("sends configured parameters and headers, and never returns header values", async () => {
    const created = await provider({
      settings: { temperature: 0.3, topP: 0.9, maxOutputTokens: 100, presencePenalty: 1, reasoningEffort: "low" },
      headers: { "X-Title": "secret-title" },
    });
    expect(created.headerNames).toEqual(["X-Title"]);
    expect(JSON.stringify(await user.json("GET", "/api/providers"))).not.toContain("secret-title");
    fake.replies.push(textReply("ok"));
    await ask(created.id);
    const request = fake.requests.at(-1)!;
    expect(request.headers["x-title"]).toBe("secret-title");
    expect(request.body).toMatchObject({ temperature: 0.3, top_p: 0.9, max_tokens: 100, presence_penalty: 1, reasoning_effort: "low", stream: true });
  });

  it("refuses reserved or malformed headers and out-of-range parameters", async () => {
    for (const extra of [{ headers: { Authorization: "x" } }, { headers: { Host: "x" } }, { headers: { "Proxy-Auth": "x" } },
      { headers: { "X-A": "a\r\nb" } }, { settings: { temperature: 3 } }, { kind: "anthropic", settings: { temperature: 1.5 } }]) {
      expect((await user.request("POST", "/api/providers", base(extra))).status, JSON.stringify(extra)).toBe(400);
    }
  });

  it("does not forward stored headers to a new origin", async () => {
    const body = base({ apiKey: "", headers: { "X-Gateway-Token": "t" } });
    const created = await user.json<Provider>("POST", "/api/providers", body);
    const moved = { ...body, baseUrl: "https://elsewhere.example/v1", headers: undefined };
    expect((await user.request("PUT", `/api/providers/${created.id}`, moved)).status).toBe(400);
    expect((await user.json<Provider>("PUT", `/api/providers/${created.id}`, { ...moved, headers: {} })).headerNames).toEqual([]);
  });

  it("marks favorites for the owner only", async () => {
    const created = await provider();
    await user.json("PATCH", `/api/providers/${created.id}/favorites`, { model: "model-z", favorite: true });
    const stored = (await user.json<Provider[]>("GET", "/api/providers")).find((p) => p.id === created.id)!;
    expect(stored.settings.models).toEqual([{ id: "model-z", favorite: true, note: "" }]);
    expect((await other.request("PATCH", `/api/providers/${created.id}/favorites`, { model: "x", favorite: true })).status).toBe(404);
  });

  it("honours the tools and vision switches", async () => {
    const created = await provider({ settings: { tools: false, vision: false } });
    const { id } = await user.json<{ id: string }>("POST", "/api/conversations", {});
    const agent = await user.request("POST", `/api/conversations/${id}/runs`, { content: "x", providerId: created.id, model: "m", mode: "agent" });
    expect(await agent.json()).toEqual({ code: "tools_disabled" });
    await user.json("PUT", `/api/conversations/${id}/file`, { path: "a.png", content: "iVBORw0KGgoAAAANSUhEUg==", encoding: "base64" });
    fake.replies.push(textReply("ok"));
    await readEvents(await user.request("POST", `/api/conversations/${id}/runs`, { content: "look", providerId: created.id, model: "m", attachments: ["a.png"] }));
    expect(JSON.stringify(fake.requests.at(-1)!.body)).toContain("image not sent");
    expect(JSON.stringify(fake.requests.at(-1)!.body)).not.toContain("image_url");
  });
});

describe("reliability", () => {
  it("retries a busy provider and succeeds", async () => {
    const created = await provider({ settings: { retries: 1 } });
    fake.replies.push(status(503), textReply("recovered"));
    expect((await ask(created.id)).message).toMatchObject({ status: "complete", content: "recovered" });
  });

  it("does not retry a rejected key", async () => {
    const created = await provider({ settings: { retries: 3 } });
    fake.replies.push(status(401), textReply("unused"));
    expect((await ask(created.id)).message).toMatchObject({ status: "error", error: "provider_auth" });
    expect(fake.requests).toHaveLength(1);
  });

  it("falls back to the next model and records both attempts", async () => {
    const created = await provider({ settings: { retries: 0, fallbackModels: ["model-b"] } });
    fake.replies.push(status(500), textReply("from b"));
    const { message } = await ask(created.id);
    expect(message).toMatchObject({ status: "complete", model: "model-b", content: "from b" });
    expect((await usage(created.name)).map((r) => [r.model, r.failures]).sort()).toEqual([["model-a", 1], ["model-b", 0]]);
  });

  it("times out a silent provider", { timeout: 20_000 }, async () => {
    const created = await provider({ settings: { timeoutSeconds: 5, retries: 0 } });
    fake.replies.push(hangingReply);
    expect((await ask(created.id)).message).toMatchObject({ status: "error", error: "provider_timeout", content: "partial" });
  });

  it("estimates cost only from prices the user entered", async () => {
    const created = await provider({ settings: { models: [{ id: "model-a", inputPrice: 1000, outputPrice: 2000 }] } });
    fake.replies.push(textReply("ok"), textReply("ok"));
    await ask(created.id);
    await ask(created.id, { model: "unpriced" });
    const rows = await usage(created.name);
    expect(rows.find((r) => r.model === "model-a")).toMatchObject({ estimatedCostUsd: 0.013, pricedRequests: 1 });
    expect(rows.find((r) => r.model === "unpriced")).toMatchObject({ estimatedCostUsd: null, pricedRequests: 0 });
  });
});

describe("wire formats", () => {
  it("reads non-streaming OpenAI replies", async () => {
    const created = await provider({ settings: { stream: false } });
    fake.replies.push(json({ choices: [{ message: { content: "whole" }, finish_reason: "stop" }], usage: { prompt_tokens: 2, completion_tokens: 1 } }));
    expect((await ask(created.id)).message).toMatchObject({ status: "complete", content: "whole", inputTokens: 2 });
    expect(fake.requests.at(-1)!.body.stream).toBe(false);
  });

  it("speaks Anthropic, streaming and not", async () => {
    const streamed = await provider({ kind: "anthropic", settings: { temperature: 0.5 } });
    fake.replies.push(events(
      { type: "message_start", message: { usage: { input_tokens: 4 } } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hello" } },
      { type: "message_delta", usage: { output_tokens: 2 } }, { type: "message_stop" }));
    expect((await ask(streamed.id)).message).toMatchObject({ content: "hello", inputTokens: 4, outputTokens: 2 });
    expect(fake.requests.at(-1)!.body).toMatchObject({ temperature: 0.5, max_tokens: 8192 });
    const whole = await provider({ kind: "anthropic", settings: { stream: false } });
    fake.replies.push(json({ type: "message", content: [{ type: "text", text: "at once" }], usage: { input_tokens: 3, output_tokens: 5 } }));
    expect((await ask(whole.id)).message).toMatchObject({ content: "at once", inputTokens: 3, outputTokens: 5 });
  });

  it("runs a Gemini tool loop, echoing thought signatures", async () => {
    const created = await provider({ kind: "gemini" });
    fake.replies.push(
      events({ candidates: [{ content: { parts: [
        { functionCall: { name: "list_files", args: {} }, thoughtSignature: "sig-1" }, { functionCall: { name: "list_files", args: {} } },
      ] }, finishReason: "STOP" }] }),
      events(
        { candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "No files." }] } }] },
        { candidates: [{ content: { parts: [] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, thoughtsTokenCount: 2, cachedContentTokenCount: 4 } }));
    const { message } = await ask(created.id, { mode: "agent", model: "gemini-test" });
    expect(message).toMatchObject({ status: "complete", content: "No files.", inputTokens: 9, outputTokens: 5 });
    const [first, second] = fake.requests;
    expect(first!.path).toBe("/v1/models/gemini-test:streamGenerateContent?alt=sse");
    expect(first!.headers["x-goog-api-key"]).toBe("sk-test");
    expect(first!.headers.authorization).toBeUndefined();
    expect(JSON.stringify(first!.body)).not.toContain("additionalProperties");
    const contents = second!.body.contents as { role: string; parts: Record<string, unknown>[] }[];
    expect(contents.at(-2)!.parts[0]).toMatchObject({ thoughtSignature: "sig-1" });
    expect(contents.at(-1)).toMatchObject({ role: "user" });
    expect(contents.at(-1)!.parts.map((p) => Object.keys(p)[0])).toEqual(["functionResponse", "functionResponse"]);
    expect(await usage(created.name)).toMatchObject([{ cachedTokens: 4, reasoningTokens: 2 }]);
  });

  it("lists Gemini models and reports a blocked prompt", async () => {
    const created = await provider({ kind: "gemini" });
    fake.replies.push(json({ models: [{ name: "models/b" }, { name: "models/a" }] }), events({ promptFeedback: { blockReason: "SAFETY" } }));
    expect(await user.json("GET", `/api/providers/${created.id}/models`)).toEqual({ models: ["a", "b"] });
    expect((await ask(created.id)).message.error).toBe("provider_rejected");
  });
});
