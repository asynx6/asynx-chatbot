import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Conversation, Message, Project, StreamEvent } from "../packages/shared/src/index.js";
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
  await alice.register(`projects-${tag}@example.com`);
  await mallory.register(`outsider-${tag}@example.com`);
  ({ id: providerId } = await alice.json<{ id: string }>("POST", "/api/providers", { name: "Fake", kind: "openai", baseUrl: fake.url, apiKey: "sk-test" }));
});
afterAll(async () => {
  await server.close();
  await fake.close();
});

const newProject = (name: string, extra = {}) => alice.json<Project>("POST", "/api/projects", { name, ...extra });
const newChat = (body = {}) => alice.json<Conversation>("POST", "/api/conversations", body);
const thread = (id: string) => alice.json<{ conversation: Conversation; messages: Message[] }>("GET", `/api/conversations/${id}`);
const put = (id: string, path: string, data: string | Buffer) => alice.json("PUT", `/api/conversations/${id}/file`,
  { path, content: Buffer.from(data).toString("base64"), encoding: "base64" });
const files = async (id: string) => (await alice.json<{ path: string }[]>("GET", `/api/conversations/${id}/files`)).map((f) => f.path);
const run = async (id: string, body: Record<string, unknown>) => readEvents<StreamEvent>(
  await alice.request("POST", `/api/conversations/${id}/runs`, { providerId, model: "model-a", ...body }));
const sent = () => fake.requests.at(-1)!.body.messages as { role: string; content: unknown }[];

describe("projects", () => {
  it("adds project and conversation instructions to the system prompt", async () => {
    const project = await newProject("Docs", { instructions: "Always answer in haiku." });
    const chat = await newChat({ projectId: project.id });
    await alice.json("PATCH", `/api/conversations/${chat.id}`, { instructions: "Mention the sea." });
    fake.replies.push(textReply("ok"));
    await run(chat.id, { content: "hi" });
    expect(sent()[0]!.content).toContain("Always answer in haiku.\n\nMention the sea.");
  });

  it("keeps workspaces separate until sharing is switched on", async () => {
    const project = await newProject("Code");
    const own = await newChat({ projectId: project.id });
    const first = await newChat({ projectId: project.id, sharedFiles: true });
    const second = await newChat({ projectId: project.id, sharedFiles: true });
    await put(first.id, "shared.txt", "team");
    await put(own.id, "private.txt", "mine");
    expect(await files(second.id)).toEqual(["shared.txt"]);
    expect(await files(own.id)).toEqual(["private.txt"]);
  });

  it("never restores a checkpoint into a different workspace", async () => {
    const project = await newProject("Restore");
    const other = await newChat({ projectId: project.id, sharedFiles: true });
    const chat = await newChat({ projectId: project.id });
    await put(other.id, "keep.txt", "shared work");
    const { id: checkpoint } = await alice.json<{ id: string }>("POST", `/api/conversations/${chat.id}/checkpoints`, {});
    await alice.json("PATCH", `/api/conversations/${chat.id}`, { sharedFiles: true });
    expect(await alice.json("GET", `/api/conversations/${chat.id}/checkpoints`)).toEqual([]);
    expect((await alice.request("POST", `/api/conversations/${chat.id}/checkpoints/${checkpoint}/restore`)).status).toBe(404);
    expect(await files(other.id)).toEqual(["keep.txt"]);
  });

  it("lets only one conversation write to a shared workspace at a time", async () => {
    const project = await newProject("Lock");
    const first = await newChat({ projectId: project.id, sharedFiles: true });
    const second = await newChat({ projectId: project.id, sharedFiles: true });
    fake.replies.push(toolReply("write_file", { path: "a.txt", content: "a" }), textReply("done"));
    let blocked = 0;
    await readEvents<StreamEvent>(await alice.request("POST", `/api/conversations/${first.id}/runs`,
      { providerId, model: "model-a", content: "write", mode: "agent", policy: "ask" }), async (event) => {
      if (event.type !== "tool.updated" || event.step.status !== "pending_approval") return;
      blocked = (await alice.request("PUT", `/api/conversations/${second.id}/file`, { path: "b.txt", content: "b" })).status;
      await alice.json("POST", `/api/conversations/${first.id}/approvals/${event.step.id}`, { approved: true });
    });
    expect(blocked).toBe(409);
    expect(await files(second.id)).toEqual(["a.txt"]);
  });

  it("is invisible and unusable to other users", async () => {
    const project = await newProject("Secret");
    const chat = await newChat({ projectId: project.id });
    fake.replies.push(textReply("answer"));
    await run(chat.id, { content: "question" });
    const message = (await thread(chat.id)).messages[0]!;
    expect(await mallory.json("GET", "/api/projects")).toEqual([]);
    expect((await mallory.request("PUT", `/api/projects/${project.id}`, { name: "Taken" })).status).toBe(404);
    expect((await mallory.request("DELETE", `/api/projects/${project.id}`)).status).toBe(404);
    expect((await mallory.request("POST", "/api/conversations", { projectId: project.id })).status).toBe(404);
    const theirs = await mallory.json<Conversation>("POST", "/api/conversations", {});
    expect((await mallory.request("PATCH", `/api/conversations/${theirs.id}`, { projectId: project.id, sharedFiles: true })).status).toBe(404);
    expect((await mallory.request("POST", `/api/conversations/${chat.id}/branch`, { messageId: message.id })).status).toBe(404);
    expect((await mallory.request("POST", `/api/conversations/${theirs.id}/branch`, { messageId: message.id })).status).toBe(404);
    expect((await mallory.request("PATCH", `/api/conversations/${theirs.id}/messages/${message.id}`, { pinned: true })).status).toBe(404);
  });

  it("keeps conversations, without their shared access, when a project is deleted", async () => {
    const project = await newProject("Gone");
    const chat = await newChat({ projectId: project.id, sharedFiles: true });
    await put(chat.id, "shared.txt", "x");
    await alice.json("DELETE", `/api/projects/${project.id}`);
    expect((await thread(chat.id)).conversation).toMatchObject({ projectId: null, sharedFiles: false });
    expect(await files(chat.id)).toEqual([]);
  });
});

describe("conversation organisation", () => {
  it("branches from a message with its own copy of the files", async () => {
    const chat = await newChat();
    await put(chat.id, "a.txt", "original");
    fake.replies.push(textReply("one"), textReply("two"));
    await run(chat.id, { content: "first" });
    await run(chat.id, { content: "second" });
    const source = (await thread(chat.id)).messages;
    const { id } = await alice.json<{ id: string }>("POST", `/api/conversations/${chat.id}/branch`, { messageId: source[1]!.id });
    const branch = await thread(id);
    expect(branch.conversation.parentId).toBe(chat.id);
    expect(branch.messages.map((m) => m.content)).toEqual(["first", "one"]);
    await put(id, "b.txt", "new");
    expect(await files(id)).toEqual(["a.txt", "b.txt"]);
    expect(await files(chat.id)).toEqual(["a.txt"]);
  });

  it("archives, pins messages and records feedback", async () => {
    const chat = await newChat();
    fake.replies.push(textReply("answer"));
    await run(chat.id, { content: `archive me ${tag}` });
    const [, answer] = (await thread(chat.id)).messages;
    await alice.json("PATCH", `/api/conversations/${chat.id}/messages/${answer!.id}`, { pinned: true, feedback: -1 });
    expect((await thread(chat.id)).messages[1]).toMatchObject({ pinned: true, feedback: -1 });
    expect((await alice.request("PATCH", `/api/conversations/${chat.id}/messages/${answer!.id}`, { feedback: 5 })).status).toBe(400);
    await alice.json("PATCH", `/api/conversations/${chat.id}`, { archived: true });
    const listed = async (query: string) => (await alice.json<Conversation[]>("GET", `/api/conversations${query}`)).some((c) => c.id === chat.id);
    expect(await listed("")).toBe(false);
    expect(await listed("?archived=true")).toBe(true);
    expect(await listed(`?q=${tag}`)).toBe(true);
  });
});

describe("attachments", () => {
  it("sends text and documents as delimited data and images as images", async () => {
    const chat = await newChat();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await put(chat.id, "attachments/notes.txt", "the launch is on Friday");
    await put(chat.id, "attachments/dot.png", png);
    fake.replies.push(textReply("seen"));
    await run(chat.id, { content: "read these", attachments: ["attachments/notes.txt", "attachments/dot.png"] });
    const parts = sent().at(-1)!.content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(parts.find((p) => p.type === "text")!.text).toContain('<attached_file path="attachments/notes.txt">\nthe launch is on Friday');
    expect(parts.find((p) => p.type === "image_url")!.image_url!.url).toBe(`data:image/png;base64,${png.toString("base64")}`);
    expect((await thread(chat.id)).messages[0]!.attachments).toHaveLength(2);
  });

  it("rejects paths outside the workspace and files that do not exist", async () => {
    const chat = await newChat();
    for (const path of ["../../etc/passwd", "/etc/passwd", "missing.txt"]) {
      const response = await alice.request("POST", `/api/conversations/${chat.id}/runs`,
        { providerId, model: "model-a", content: "x", attachments: [path] });
      expect(response.status, path).toBeGreaterThanOrEqual(400);
      expect(response.status, path).toBeLessThan(500);
    }
    expect((await thread(chat.id)).messages).toEqual([]);
  });
});
