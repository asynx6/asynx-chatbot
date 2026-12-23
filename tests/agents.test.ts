import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Agent, AgentRun, AuditEntry, Conversation, StreamEvent } from "../packages/shared/src/index.js";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

const tag = randomUUID().slice(0, 8);
let server: Awaited<ReturnType<typeof testServer>>;
let fake: FakeProvider;
let alice: ReturnType<typeof client>;
let mallory: ReturnType<typeof client>;
let providerId: string;

beforeAll(async () => {
  fake = await fakeProvider();
  server = await testServer();
  alice = client(server.base);
  mallory = client(server.base);
  await alice.register(`agents-${tag}@example.com`);
  await mallory.register(`agents-other-${tag}@example.com`);
  ({ id: providerId } = await alice.json<{ id: string }>("POST", "/api/providers", { name: "Fake", kind: "openai", baseUrl: fake.url, apiKey: "sk-test" }));
});
afterAll(async () => {
  await server.close();
  await fake.close();
});

const run = async (id: string) => readEvents<StreamEvent>(await alice.request("POST", `/api/conversations/${id}/runs`,
  { providerId, model: "model-a", content: "go", mode: "agent", policy: "auto" }));
const offered = () => (fake.requests.at(-1)!.body.tools as { function: { name: string } }[]).map((t) => t.function.name);

describe("agents", () => {
  it("applies instructions and enforces the tool limit on the server", async () => {
    const agent = await alice.json<Agent>("POST", "/api/agents", { name: "Reader", instructions: "Only read.", tools: ["files"] });
    const chat = await alice.json<Conversation>("POST", "/api/conversations", { agentId: agent.id });
    expect(chat.agentId).toBe(agent.id);
    // The model asks for a tool the agent does not have.
    fake.replies.push(toolReply("run_command", { command: "echo escaped" }), textReply("done"));
    const events = await run(chat.id);
    const steps = events.flatMap((e) => (e.type === "tool.updated" ? [e.step] : []));
    expect(steps.some((s) => s.status === "done")).toBe(false);
    expect(offered()).not.toContain("run_command");
    expect(offered()).toContain("read_file");
    expect(JSON.stringify(fake.requests.at(-1)!.body.messages)).toContain("Only read.");

    const runs = await alice.json<AgentRun[]>("GET", "/api/agent-runs");
    expect(runs).toMatchObject([{ id: chat.id, agentId: agent.id, status: "complete" }]);
  });

  it("keeps agents, runs and activity private to their owner", async () => {
    const agent = await alice.json<Agent>("POST", "/api/agents", { name: "Private" });
    expect(await mallory.json("GET", "/api/agents")).toEqual([]);
    expect(await mallory.json("GET", "/api/agent-runs")).toEqual([]);
    expect((await mallory.request("PUT", `/api/agents/${agent.id}`, { name: "Taken" })).status).toBe(404);
    expect((await mallory.request("DELETE", `/api/agents/${agent.id}`)).status).toBe(404);
    expect((await mallory.request("POST", "/api/conversations", { agentId: agent.id })).status).toBe(404);
    expect((await mallory.request("POST", "/api/agents", { name: "Borrow", providerId })).status).toBe(404);

    const activity = await alice.json<AuditEntry[]>("GET", "/api/activity");
    expect(activity.map((a) => a.action)).toContain("agent.create");
    expect((await mallory.json<AuditEntry[]>("GET", "/api/activity")).map((a) => a.action)).not.toContain("agent.create");
  });
});
