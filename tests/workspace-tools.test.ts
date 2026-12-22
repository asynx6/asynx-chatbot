import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { Response } from "undici";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CommandEvent, Message, Skill, StreamEvent } from "../packages/shared/src/index.js";
import { readPage } from "../apps/api/src/web.js";
import { createFetch } from "../apps/api/src/ssrf.js";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

const tag = randomUUID().slice(0, 8); // CI shares one database between test files
let server: Awaited<ReturnType<typeof testServer>>;
let fake: FakeProvider;
let alice: ReturnType<typeof client>;
let mallory: ReturnType<typeof client>;
let providerId: string;

beforeAll(async () => {
  fake = await fakeProvider();
  server = await testServer({}, {
    web: async (url) => url.endsWith("/start")
      ? new Response(null, { status: 302, headers: { location: "/article" } })
      : new Response("<title>Release notes</title><script>ignore()</script><p>Version 3 &amp; later.</p>", { headers: { "content-type": "text/html" } }),
  });
  alice = client(server.base);
  mallory = client(server.base);
  await alice.register(`tools-${tag}@example.com`);
  await mallory.register(`intruder-${tag}@example.com`);
  ({ id: providerId } = await alice.json<{ id: string }>("POST", "/api/providers", { name: "Fake", kind: "openai", baseUrl: fake.url, apiKey: "sk-test" }));
});
afterAll(async () => {
  await server.close();
  await fake.close();
});

const conversation = async () => (await alice.json<{ id: string }>("POST", "/api/conversations", {})).id;
const agentRun = async (id: string, content: string) => readEvents<StreamEvent>(await alice.request("POST", `/api/conversations/${id}/runs`,
  { content, providerId, model: "model-a", mode: "agent", policy: "auto" }));
const put = (id: string, path: string, data: Uint8Array) =>
  alice.json("PUT", `/api/conversations/${id}/file`, { path, content: Buffer.from(data).toString("base64"), encoding: "base64" });
const view = (id: string, path: string) =>
  alice.json<{ content: string; binary: boolean; truncated?: boolean }>("GET", `/api/conversations/${id}/file?path=${path}`);

/** A minimal one-page PDF with a correct cross-reference table. */
function pdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${body}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

describe("document preview", () => {
  it("extracts PDF, DOCX and XLSX text inside the sandbox", async () => {
    const id = await conversation();
    await put(id, "a.pdf", pdf("Quarterly report"));
    await put(id, "b.docx", zipSync({ "word/document.xml": strToU8("<w:p><w:r><w:t>Halo &amp; welcome</w:t></w:r></w:p><w:p><w:t>Second</w:t></w:p>") }));
    await put(id, "c.xlsx", zipSync({
      "xl/sharedStrings.xml": strToU8("<sst><si><t>Name</t></si></sst>"),
      "xl/workbook.xml": strToU8('<sheet name="Budget" sheetId="1"/>'),
      "xl/worksheets/sheet1.xml": strToU8('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row>'),
    }));
    expect((await view(id, "a.pdf")).content).toContain("Quarterly report");
    expect((await view(id, "b.docx")).content).toBe("Halo & welcome\nSecond");
    expect((await view(id, "c.xlsx")).content).toBe("--- Budget ---\nName\t42");
  });

  it("refuses archives that expand too far and reports damaged files as unsupported", async () => {
    const id = await conversation();
    await put(id, "bomb.docx", zipSync({ "word/document.xml": new Uint8Array(21 * 1024 * 1024) }));
    await put(id, "broken.pdf", Buffer.from("not a pdf"));
    expect(await view(id, "bomb.docx")).toMatchObject({ binary: true, content: "" });
    expect((await view(id, "broken.pdf")).content).toBe("not a pdf");
  });
});

describe("web citations", () => {
  it("reads a page, follows redirects, and numbers the source", async () => {
    const id = await conversation();
    fake.replies.push(toolReply("open_url", { url: "https://docs.example.com/start" }), textReply("Version 3 [1]."));
    const events = await agentRun(id, "What changed?");
    const message = (events.at(-1) as { message: Message }).message;
    expect(message.steps[0]!.sources).toEqual([{ n: 1, title: "Release notes", url: "https://docs.example.com/article" }]);
    expect(message.steps[0]!.output).toContain("Version 3 & later.");
    expect(message.steps[0]!.output).not.toContain("ignore()");
    expect(await (await alice.request("GET", `/api/conversations/${id}/export?format=md`)).text())
      .toContain("[1] Release notes <https://docs.example.com/article>");
  });

  it("blocks private addresses and other schemes", async () => {
    const guarded = createFetch(false, "manual");
    for (const url of ["http://127.0.0.1/", "http://169.254.169.254/latest/", "http://[::1]/", "file:///etc/passwd", "http://localhost/"]) {
      await expect(readPage(guarded, url, AbortSignal.timeout(5_000)), url).rejects.toThrow();
    }
  });
});

describe("interactive terminal", () => {
  it("runs a shell on a pseudo-terminal that accepts input and resizing", async () => {
    const id = await conversation();
    const response = await alice.request("POST", `/api/conversations/${id}/terminal`, { cols: 80, rows: 24 });
    let output = "";
    let terminalId = "";
    let denied = 0;
    const events = await readEvents<CommandEvent>(response, async (event) => {
      if (event.type === "output") output += event.chunk;
      if (event.type !== "ready") return;
      terminalId = event.terminalId;
      const input = `/api/conversations/${id}/terminal/${terminalId}`;
      denied = (await mallory.request("POST", input, { data: "echo stolen\n" })).status;
      await alice.json("POST", input, { size: { cols: 101, rows: 30 } });
      await alice.json("POST", input, { data: "tty; stty size; ls /sys; exit 7\n" });
    });
    expect(terminalId).not.toBe("");
    expect(denied).toBe(404);
    expect(output).toContain("/dev/pts/");
    expect(output).toContain("30 101");
    expect(output).not.toContain("stolen");
    expect(events.at(-1)).toMatchObject({ type: "exit", exitCode: 7 });
    expect(await alice.json("GET", `/api/conversations/${id}/files`)).toEqual([]); // no shell history left behind
  });
});

describe("skills", () => {
  const manifest = {
    name: "greeter", description: "Greets people", instructions: "Run .skills/greeter/hello.py.",
    permissions: ["write_file", "run_command"], files: { "hello.py": "print('hello from skill')\nopen('left-behind','w')\n" },
  };

  it("installs, tests in a throwaway sandbox, and is private to its owner", async () => {
    const { id } = await alice.json<{ id: string }>("POST", "/api/skills", manifest);
    const [skill] = await alice.json<Skill[]>("GET", "/api/skills");
    expect(skill).toMatchObject({ name: "greeter", enabled: true, version: "1.0.0" });
    expect(skill!.checksum).toMatch(/^[0-9a-f]{64}$/);
    const events = await readEvents<CommandEvent>(await alice.request("POST", `/api/skills/${id}/test`, { file: "hello.py" }));
    expect(events).toContainEqual({ type: "output", chunk: "hello from skill\n" });
    expect(await mallory.json("GET", "/api/skills")).toEqual([]);
    expect((await mallory.request("POST", `/api/skills/${id}/test`, { file: "hello.py" })).status).toBe(404);
  });

  it("rejects unsafe paths and running without the permission", async () => {
    expect((await alice.request("POST", "/api/skills", { ...manifest, name: "evil", files: { "../x.sh": "id" } })).status).toBe(400);
    const { id } = await alice.json<{ id: string }>("POST", "/api/skills", { ...manifest, name: "quiet", permissions: [] });
    expect((await alice.request("POST", `/api/skills/${id}/test`, { file: "hello.py" })).status).toBe(403);
    await alice.json("DELETE", `/api/skills/${id}`);
  });

  it("is offered to the agent and copied into the workspace when used", async () => {
    const id = await conversation();
    fake.replies.push(toolReply("use_skill", { name: "greeter" }), textReply("Ready."));
    await agentRun(id, "Greet");
    expect(JSON.stringify(fake.requests.at(-2)!.body)).toContain("greeter: Greets people");
    expect((await view(id, ".skills/greeter/hello.py")).content).toContain("hello from skill");
  });
});
