import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pickSkillDirs } from "../apps/api/src/skills.js";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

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
  await api.session();
  return api;
};
const skillMd = (name: string, body: string) => `---\nname: ${name}\ndescription: Use for ${name} tasks.\n---\n\n${body}\n`;
const b64 = (data: Uint8Array | string) => Buffer.from(data).toString("base64");
const userFolders = async () => {
  const root = path.join(server.config.dataDir, "skills");
  if (!existsSync(root)) return [];
  return (await readdir(root, { recursive: true })).map((f) => f.split(path.sep).join("/"));
};
type Listed = { packs: { id: string; installed: boolean }[]; skills: { pack: string; folder: string }[] };
const chat = (content: string) => ({
  provider: { name: "Test", baseUrl: provider.url, apiKey: "sk-test" }, model: "model-a", system: "Be brief.",
  messages: [{ role: "user", content }], temperature: 0.5, maxTokens: 256, stream: true, capabilities: [],
  permissions: { fileRead: "allow", fileWrite: "allow", network: "allow", terminal: "allow" },
});

describe("skills", () => {
  it("starts with the catalog offered and nothing installed", async () => {
    const listed = await (await browser()).json<Listed>("GET", "/api/skills");
    expect(listed.packs).toHaveLength(10);
    expect(listed.packs.every((p) => !p.installed)).toBe(true);
    expect(listed.skills).toEqual([]);
  });

  it("installs an upload, uses it for /name, and deletes the folder on uninstall", async () => {
    const api = await browser();
    const zip = zipSync({
      "kit/skills/haiku/SKILL.md": strToU8(skillMd("haiku", "Answer in a haiku.")),
      "kit/skills/haiku/forms.txt": strToU8("5-7-5"),
      "kit/skills/pirate/SKILL.md": strToU8(skillMd("pirate", "Talk like a pirate.")),
      "../escape.txt": strToU8("no"),
    });
    expect(await api.json("POST", "/api/skills/upload", { name: "my kit.zip", data: b64(zip) })).toMatchObject({ id: "custom-my-kit", skills: 2 });
    expect((await api.json<Listed>("GET", "/api/skills")).skills.map((s) => s.folder).sort()).toEqual(["haiku", "pirate"]);
    expect((await userFolders()).some((f) => f.endsWith("custom-my-kit/repo/kit/skills/haiku/forms.txt"))).toBe(true);
    expect((await userFolders()).some((f) => f.includes("escape"))).toBe(false);
    // Another browser does not see it.
    expect((await (await browser()).json<Listed>("GET", "/api/skills")).skills).toEqual([]);

    provider.replies.push(toolReply("read_skill", { name: "haiku", file: "forms.txt" }), textReply("done"));
    await readEvents(await api.request("POST", "/api/runs", chat("please /haiku about rain")));
    const [first, second] = provider.requests.slice(-2).map((r) => JSON.stringify(r.body));
    expect(first).toContain("Answer in a haiku.");
    expect(first).not.toContain("Talk like a pirate.");
    expect(second).toContain("5-7-5");

    // Naming the skill in plain words works too, without the slash command.
    provider.replies.push(textReply("done"));
    await readEvents(await api.request("POST", "/api/runs", chat("please make it a haiku")));
    expect(JSON.stringify(provider.requests.at(-1)!.body)).toContain("Answer in a haiku.");

    await api.json("DELETE", "/api/skills/custom-my-kit");
    expect((await api.json<Listed>("GET", "/api/skills")).skills).toEqual([]);
    expect((await userFolders()).some((f) => f.includes("custom-my-kit"))).toBe(false);
  });

  it("accepts a single SKILL.md and refuses other things", async () => {
    const api = await browser();
    expect(await api.json("POST", "/api/skills/upload", { name: "SKILL.md", data: b64(skillMd("Tidy Up", "Tidy.")) })).toMatchObject({ id: "custom-tidy-up", skills: 1 });
    expect((await api.request("POST", "/api/skills/upload", { name: "a.zip", data: b64("not a zip") })).status).toBe(400);
    expect((await api.request("POST", "/api/skills/upload", { name: "a.exe", data: b64("x") })).status).toBe(400);
    expect((await api.request("DELETE", "/api/skills/..%2F..")).status).toBe(404);
    for (const url of ["file:///etc", "http://github.com/a/b", "ssh://git@host/x", "--upload-pack=touch /tmp/x", "https://user:pw@github.com/a/b"]) {
      expect((await api.request("POST", "/api/skills/install", { url })).status).toBe(400);
    }
  });

  it("asks before the assistant installs a skill", async () => {
    const api = await browser();
    provider.replies.push(toolReply("install_skill", { url: "https://github.com/a/b" }), textReply("ok"));
    const events = await readEvents<{ type: string; runId: string; callId: string }>(
      await api.request("POST", "/api/runs", chat("install skill https://github.com/a/b")),
      async (e) => {
        if (e.type === "approve") await api.json("POST", `/api/runs/${e.runId}/approve`, { callId: e.callId, approved: false });
      });
    expect(events.some((e) => e.type === "approve")).toBe(true);
    expect((await api.json<Listed>("GET", "/api/skills")).skills).toEqual([]);
  });

  it("takes each skill of a repository once, from the best place", () => {
    const files = ["skills/a/SKILL.md", ".cursor/skills/a/SKILL.md", "docs/x/skills/a/SKILL.md", "SKILL.md", "plugins/p/skills/b/SKILL.md", "tests/fixtures/c/SKILL.md"];
    expect(pickSkillDirs(files)).toEqual(["plugins/p/skills/b", "skills/a"]);
    expect(pickSkillDirs(files, ".cursor/skills/*")).toEqual([".cursor/skills/a"]);
  });
});
