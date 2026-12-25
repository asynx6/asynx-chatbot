// Checks every feature against the production build, asserting on what the model actually receives.
// Run `npm run build` first. The stand-in provider below records requests and calls the tools it is told to.
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

const PORT = 3198;
const base = `http://127.0.0.1:${PORT}`;
const requests = [];
let queue = []; // tool calls the "model" will make next

const provider = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "test-model" }, { id: "no-tools" }] }));
    const body = JSON.parse(raw);
    requests.push(body);
    if (body.model === "no-tools" && body.tools) { res.writeHead(400); return res.end("{}"); }
    const last = body.messages.at(-1);
    const user = [...body.messages].reverse().find((m) => m.role === "user");
    const text = typeof user.content === "string" ? user.content : user.content[0].text;
    const call = queue.shift();
    const say = call?.[2] ?? "";
    const content = last.role === "tool" ? `Tool said: ${last.content.slice(0, 80).replace(/\n/g, " ")}` : `Reply to: ${text.slice(0, 40)}`;
    const delta = call ? { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { content };
    const finish = call ? "tool_calls" : "stop";
    if (!body.stream) return res.end(JSON.stringify({ choices: [{ message: { ...(say ? { content: say } : {}), ...delta }, finish_reason: finish }] }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    if (say) send({ choices: [{ delta: { content: say } }] });
    send({ choices: [{ delta }] });
    if (text.startsWith("slow")) return; // never finishes, so it can be stopped
    send({ choices: [{ delta: {}, finish_reason: finish }] });
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

const dataDir = await mkdtemp(path.join(tmpdir(), "asx-feat-"));
const app = spawn(process.execPath, ["scripts/start.mjs"], {
  env: { PATH: process.env.PATH, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_PRIVATE_PROVIDER_URLS: "true", ALLOW_STDIO_MCP: "true", ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}) },
  stdio: ["ignore", "ignore", "inherit"],
});

const results = [];
let browser, page;
try {
  await expect.poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, { timeout: 30_000 }).toBe(200);
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "en-US", reducedMotion: "reduce", acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));

  const go = async (hash) => { await page.evaluate((h) => { window.history.pushState(null, "", h); window.dispatchEvent(new window.PopStateEvent("popstate")); }, hash); await page.waitForTimeout(350); };
  const composer = page.getByRole("textbox", { name: "Message" });
  const log = page.getByRole("log", { name: "Conversation" });
  const dialog = page.getByRole("dialog");
  const system = () => requests.at(-1).messages.find((m) => m.role === "system").content;
  const toolNames = (r = requests.at(-1)) => (r.tools ?? []).map((t) => t.function.name);
  const toolResults = () => requests.at(-1).messages.filter((m) => m.role === "tool").map((m) => m.content);

  /** Sends a message and waits for the reply to finish. */
  const send = async (text, { calls = [], answer } = {}) => {
    queue = [...calls];
    const before = requests.length;
    await composer.fill(text);
    await composer.press("Enter");
    if (answer) await dialog.getByRole("button", { name: answer }).click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(before + calls.length + 1);
    await expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0, { timeout: 30_000 });
  };
  const newChat = async () => { await go("/"); await expect(composer).toBeVisible(); };
  const mode = async (name) => {
    await page.getByRole("button", { name: /^Mode:/ }).click();
    await page.getByRole("menu").getByText(name, { exact: true }).click();
  };
  const settings = async (section) => go(`/settings/${section}`);
  const permission = async (label, value) => { await settings("permissions"); await page.getByLabel(label).selectOption(value); };
  const toggleTool = async (label) => { await settings("tools"); await page.getByRole("switch", { name: label }).click(); };

  const check = async (name, fn) => {
    try {
      await fn();
      results.push(["ok", name]);
    } catch (error) {
      results.push(["FAIL", `${name}: ${error.message.split("\n").slice(0, 4).join(" | ")}`]);
      queue = [];
      await page.keyboard.press("Escape");
      await page.reload();
    }
  };

  await page.goto(base);
  await settings("models");
  await page.getByRole("button", { name: /Custom endpoint/ }).first().click();
  // A trailing comma and space, as easily happens when pasting.
  await page.getByLabel("Base URL").fill(`http://127.0.0.1:${provider.address().port}/v1, `);
  await page.getByLabel("Models").fill("test-model, no-tools");
  await page.getByRole("switch", { name: "Enable Custom endpoint" }).click();

  await check("provider: connection test tolerates a trailing comma", async () => {
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("Connection successful")).toBeVisible();
  });
  await check("chat: replies without choosing a default model, and keeps history", async () => {
    await newChat();
    await send("first question");
    await expect(log.getByText("Reply to: first question")).toBeVisible();
    await send("second question");
    const roles = requests.at(-1).messages.map((m) => m.role).join();
    expect(roles).toBe("system,user,assistant,user");
  });
  await check("chat: regenerate, edit and retry, feedback", async () => {
    const before = requests.length;
    await page.getByRole("button", { name: "Regenerate" }).last().click();
    await expect.poll(() => requests.length).toBe(before + 1);
    await expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0);
    await page.getByRole("button", { name: "Edit and retry" }).last().click({ force: true });
    await page.getByRole("textbox", { name: "Edit message" }).fill("edited question");
    await page.getByRole("textbox", { name: "Edit message" }).press("Control+Enter");
    await expect(log.getByText("Reply to: edited question")).toBeVisible();
    await page.getByRole("button", { name: "Good response" }).last().click();
  });
  await check("chat: stop a running reply", async () => {
    await composer.fill("slow reply please");
    await composer.press("Enter");
    await page.getByRole("button", { name: "Stop generating" }).click();
    await expect(composer).toBeEnabled();
    await expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0);
    await expect(log.getByText("Reply to: slow reply please")).toBeVisible();
  });
  await check("chat: attachment content reaches the model", async () => {
    await newChat();
    await page.locator('input[type="file"]').last().setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("secret-attachment-123") });
    await expect(page.getByText("Uploading")).toHaveCount(0);
    await send("read the attachment");
    expect(JSON.stringify(requests.at(-1).messages)).toContain("secret-attachment-123");
  });
  await check("chat: a DOCX attachment is converted to text", async () => {
    await newChat();
    const docx = zipSync({ "word/document.xml": strToU8("<w:document><w:body><w:p><w:r><w:t>docx-marker-999</w:t></w:r></w:p></w:body></w:document>") });
    await page.locator('input[type="file"]').last().setInputFiles({ name: "report.docx", mimeType: "application/octet-stream", buffer: Buffer.from(docx) });
    await page.waitForTimeout(300);
    await expect(page.getByText("Uploading")).toHaveCount(0);
    await send("read the document");
    expect(JSON.stringify(requests.at(-1).messages)).toContain("docx-marker-999");
    await go("/files");
    await expect(page.getByText(".attachment-")).toHaveCount(0);
  });
  await check("chat: a model without tool support still answers", async () => {
    await newChat();
    await page.getByRole("button", { name: "Select model" }).click();
    await page.getByRole("menu").getByText("no-tools").click();
    await newChat(); await mode("Agent");
    const before = requests.length;
    await composer.fill("hello plain model");
    await composer.press("Enter");
    await expect(log.getByText("Reply to: hello plain model")).toBeVisible();
    expect(requests.length).toBe(before + 2);
    await page.getByRole("button", { name: "Select model" }).click();
    await page.getByRole("menu").getByText("test-model").click();
    await mode("Ask");
  });

  await check("system prompt: custom text and preset are sent", async () => {
    await settings("prompts");
    await page.getByRole("button", { name: "Engineer" }).click();
    await newChat(); await send("preset check");
    expect(system()).toContain("senior software engineer");
    await settings("prompts");
    await page.getByLabel("System prompt").fill("ALWAYS-SAY-BANANA");
    await newChat(); await send("custom check");
    expect(system().startsWith("ALWAYS-SAY-BANANA")).toBe(true);
  });
  await check("personalization: name, about and response style are sent", async () => {
    await settings("personalization");
    await page.getByLabel("Display name").fill("Budi");
    await page.getByLabel("About you").fill("I write Go in Jakarta");
    await page.getByLabel("Response style").selectOption("concise");
    await newChat(); await send("who am I");
    for (const part of ["The user's name is Budi.", "About the user: I write Go in Jakarta", "Keep answers brief."]) expect(system()).toContain(part);
  });
  await check("personalization: send with Ctrl+Enter", async () => {
    await settings("personalization");
    await page.getByRole("switch", { name: "Send with Enter" }).click();
    await newChat();
    const before = requests.length;
    await composer.fill("ctrl enter message");
    await composer.press("Enter");
    await page.waitForTimeout(400);
    expect(requests.length).toBe(before);
    await composer.press("Control+Enter");
    await expect.poll(() => requests.length).toBe(before + 1);
    await settings("personalization");
    await page.getByRole("switch", { name: "Send with Enter" }).click();
  });
  await check("API settings: temperature, max tokens and non-streaming", async () => {
    await settings("api");
    await page.getByLabel("Temperature").fill("1.3");
    await page.getByLabel("Max tokens").fill("512");
    await page.getByRole("switch", { name: "Stream responses" }).click();
    await newChat(); await send("params");
    const r = requests.at(-1);
    expect([r.temperature, r.max_tokens, r.stream]).toEqual([1.3, 512, false]);
    await expect(log.getByText("Reply to: params")).toBeVisible();
    await settings("api");
    await page.getByRole("switch", { name: "Stream responses" }).click();
  });
  await check("modes: ask has no file or command tools, plan asks for a plan, agent has them", async () => {
    await newChat(); await mode("Ask"); await send("ask mode");
    expect(toolNames()).not.toContain("run_command");
    await mode("Plan"); await send("plan mode");
    expect(system()).toContain("step-by-step plan only");
    expect(toolNames()).not.toContain("write_file");
    await mode("Agent"); await send("agent mode");
    for (const t of ["list_files", "read_file", "write_file", "edit_file", "run_command", "open_url"]) expect(toolNames()).toContain(t);
  });

  await check("permission ask: approve runs the command", async () => {
    await newChat(); await mode("Agent");
    await send("run it", { calls: [["run_command", { command: "echo approved-$((6*7))" }]], answer: "Allow" });
    expect(toolResults().at(-1)).toContain("approved-42");
  });
  await check("permission ask: deny blocks the write", async () => {
    await newChat();
    await send("write it", { calls: [["write_file", { path: "denied.txt", content: "x" }]], answer: /Deny|Cancel/ });
    expect(toolResults().at(-1)).toContain("declined");
    await go("/files");
    await expect(page.getByRole("button", { name: "Open denied.txt" })).toHaveCount(0);
  });
  await check("permission allow: no dialog, file written then read back", async () => {
    await permission("Write files", "allow");
    await permission("Run commands", "allow");
    await newChat();
    await send("write and read", { calls: [["write_file", { path: "hello.txt", content: "tool-wrote-this" }], ["read_file", { path: "hello.txt" }], ["list_files", {}]] });
    expect(toolResults()[1]).toBe("tool-wrote-this");
    expect(toolResults()[2]).toContain("hello.txt");
    await go("/files");
    await expect(page.getByRole("button", { name: "Open hello.txt" })).toBeVisible();
  });
  await check("chat: text, action card, then text in order, and after reload", async () => {
    await newChat(); await mode("Agent");
    await send("show the steps", { calls: [["read_file", { path: "hello.txt" }, "Let me open the file."]] });
    const assistant = log.locator('[data-role="assistant"]').last();
    await expect(assistant.locator('[data-part="text"]').first()).toContainText("Let me open the file.");
    await expect(assistant.locator('[data-part="step"]')).toContainText("Reading file");
    await expect(assistant.locator('[data-part="step"]')).toContainText("hello.txt");
    await expect(assistant.locator('[data-part="text"]').last()).toContainText("Tool said: tool-wrote-this");
    expect(await assistant.locator("[data-part]").evaluateAll((els) => els.map((e) => e.getAttribute("data-part")))).toEqual(["text", "step", "text"]);
    await page.waitForTimeout(400);
    await page.reload();
    const reloaded = page.getByRole("log", { name: "Conversation" }).locator('[data-role="assistant"]').last();
    await expect(reloaded.locator('[data-part="text"]').first()).toContainText("Let me open the file.");
    await expect(reloaded.locator('[data-part="step"]')).toContainText("Reading file");
    await expect(reloaded.locator('[data-part="text"]').last()).toContainText("Tool said: tool-wrote-this");
    expect(await reloaded.locator("[data-part]").evaluateAll((els) => els.map((e) => e.getAttribute("data-part")))).toEqual(["text", "step", "text"]);
  });
  await check("permission deny: the tool is not offered", async () => {
    await permission("Write files", "deny");
    await permission("Read files", "deny");
    await permission("Run commands", "deny");
    await permission("Network access", "deny");
    await newChat(); await send("nothing allowed");
    // Helpers have no more tools than their caller, so they stay available.
    expect(toolNames()).toEqual(["run_subagents"]);
    await go("/terminal");
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeDisabled();
    for (const [label, value] of [["Write files", "allow"], ["Read files", "allow"], ["Run commands", "allow"], ["Network access", "ask"]]) await permission(label, value);
  });
  await check("permission network ask: opening a page asks first", async () => {
    await newChat();
    await send("open a page", { calls: [["open_url", { url: "http://10.0.0.1/" }]], answer: "Allow" });
    expect(toolResults().at(-1)).toMatch(/blocked|refused|not allowed|private/i);
  });
  await check("tools toggles remove tools", async () => {
    await toggleTool("File access");
    await newChat(); await send("no files");
    expect(toolNames()).not.toContain("read_file");
    expect(toolNames()).toContain("run_command");
    await toggleTool("Code interpreter");
    await toggleTool("Terminal");
    await newChat(); await send("no commands");
    expect(toolNames()).not.toContain("run_command");
    await go("/terminal");
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeDisabled();
    await toggleTool("Web search");
    await newChat(); await send("no web");
    expect(toolNames()).not.toContain("open_url");
    for (const t of ["File access", "Code interpreter", "Terminal", "Web search"]) await toggleTool(t);
    // Every mode can search without a button.
    for (const name of ["Ask", "Plan"]) {
      await newChat();
      await mode(name);
      await send(`look it up in ${name}`);
      expect(toolNames()).toContain("web_search");
      await expect(page.getByRole("switch", { name: "Web search" })).toHaveCount(0);
    }
    await mode("Agent");
    await toggleTool("Subagents");
    await newChat(); await send("no helpers");
    expect(toolNames()).not.toContain("run_subagents");
    await toggleTool("Subagents");
  });

  await check("terminal: commands, errors, history, completion, sandbox limits", async () => {
    await go("/terminal");
    const input = page.getByRole("textbox", { name: "Terminal input" });
    const out = page.getByRole("log");
    const run = async (command, expected) => {
      const local = command === "help" || command === "history";
      const done = local ? null : page.waitForResponse((r) => r.url().endsWith("/api/terminal"));
      await input.fill(command);
      await input.press("Enter");
      await done;
      await expect(out).toContainText(expected);
    };
    await run("cat hello.txt; echo", "tool-wrote-this");
    await run("python3 -c 'print(2**10)'", "1024");
    await run("node -e 'console.log(\"node-\"+process.versions.node.split(\".\")[0])'", /node-\d+/);
    await run("git --version", "git version");
    await run("ls /nope", "No such file");
    await run("getent hosts github.com || echo no-network", "no-network");
    await run("help", "isolated Linux sandbox");
    await run("history", "git --version");
    await input.fill("cat hel");
    await input.press("Tab");
    await expect(input).toHaveValue("cat hello.txt");
    await input.fill("");
    await input.press("ArrowUp");
    await expect(input).toHaveValue("history");
    await input.press("Control+l");
    await expect(out).not.toContainText("git version");
  });

  const skillFolders = async () => {
    const root = path.join(dataDir, "skills");
    const users = await readdir(root).catch(() => []);
    return (await Promise.all(users.map((u) => readdir(path.join(root, u))))).flat().sort();
  };
  const packs = { humanizer: "Humanizer", "rust-anything": "Rust Anything", superpowers: "Superpowers", codegraph: "CodeGraph", "understand-anything": "Understand Anything", cybersecurity: "Cybersecurity Skills", karpathy: "Karpathy Guidelines", ecc: "ECC", "ui-ux-pro-max": "UI/UX Pro Max", stitch: "Stitch Skills" };
  const card = (id) => page.locator(`[data-pack="${id}"]`);
  const install = async (id) => {
    await card(id).getByRole("button", { name: "Install", exact: true }).click();
    await expect(card(id).getByRole("button", { name: "Uninstall" })).toBeVisible({ timeout: 300_000 });
  };
  const options = page.getByRole("listbox", { name: "Skills" }).getByRole("option");
  const blue = page.locator("[data-skill]");

  await check("skills: nothing is preinstalled", async () => {
    await go("/skills");
    await expect(page.getByText("0 installed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Install", exact: true })).toHaveCount(10);
    expect(await skillFolders()).toEqual([]);
  });
  for (const [id, name] of Object.entries(packs)) {
    await check(`skills: install ${name} by cloning`, async () => {
      await go("/skills");
      await install(id);
      expect(await skillFolders()).toContain(id);
    });
  }
  await check("skills: '/huma' lists the match; clicking it inserts a blue command", async () => {
    await newChat(); await mode("Ask");
    await composer.pressSequentially("/huma");
    await expect(options.first()).toContainText("/humanizer");
    await options.first().click();
    await expect(composer).toHaveValue("/humanizer ");
    await expect(blue).toHaveText("/humanizer");
    expect(await blue.evaluate((e) => e.ownerDocument.defaultView.getComputedStyle(e).color)).toMatch(/rgb\((37, 99, 235|96, 165, 250)\)/);
    await composer.pressSequentially("fix this /not-a-skill");
    await expect(blue).toHaveCount(1);
    await composer.press("Enter");
    await expect(log.locator("[data-skill]")).toHaveText("/humanizer");
    await expect.poll(() => system()).toContain('<skill id="humanizer/humanizer">');
  });
  await check("skills: the '/' menu works with the keyboard", async () => {
    await newChat();
    await composer.pressSequentially("/");
    await expect(options.nth(5)).toBeVisible();
    await composer.pressSequentially("systematic-deb");
    await composer.press("Enter");
    await expect(composer).toHaveValue("/systematic-debugging ");
    await composer.fill("");
    await composer.pressSequentially("/brain");
    await composer.press("Escape");
    await expect(options).toHaveCount(0);
  });
  await check("skills: index in the instructions, Karpathy always applied", async () => {
    await newChat(); await send("skills check");
    expect(system()).toContain("Installed skills");
    for (const id of Object.keys(packs)) expect(system()).toContain(`- ${id} (`);
    expect(system()).toContain('<skill id="karpathy/karpathy-guidelines">');
    await send("use the systematic-debugging skill");
    expect(system()).toContain('<skill id="superpowers/systematic-debugging">');
  });
  await check("skills: the model can search, load and read files", async () => {
    await newChat();
    await send("find a skill", { calls: [["find_skills", { query: "memory forensics volatility" }]] });
    const found = toolResults().at(-1);
    expect(found).toContain("cybersecurity/");
    const id = found.split(" — ")[0];
    await send("load it", { calls: [["read_skill", { name: id }], ["read_skill", { name: "superpowers/test-driven-development" }], ["read_skill", { name: "rust-anything", file: "whole-app.md" }], ["read_skill", { name: "ecc/../../package.json" }], ["read_skill", { name: "humanizer", file: "../../.asx.json" }]] });
    const [a, b, c, d, e] = toolResults();
    expect(a).toContain(`Skill ${id}`);
    expect(b).toContain("/opt/skills/superpowers/repo/skills/test-driven-development");
    expect(c.length).toBeGreaterThan(500);
    expect(d).toContain("No installed skill");
    expect(e).toContain("is not a file");
  });
  await check("skills: every pack's instructions load", async () => {
    await newChat();
    const ids = ["humanizer", "rust-anything", "superpowers/brainstorming", "codegraph", "understand-anything/understand", "karpathy-guidelines", "ecc/coding-standards", "ui-ux-pro-max/ui-ux-pro-max", "stitch/design-md"];
    await send("load all", { calls: ids.map((name) => ["read_skill", { name }]) });
    const out = toolResults();
    ids.forEach((id, i) => expect(out[i], id).toMatch(/^Skill [\w-]+\//));
  });
  await check("skills: UI/UX search script runs in the sandbox", async () => {
    await newChat(); await mode("Agent");
    await send("design", { calls: [["run_command", { command: "python3 /opt/skills/ui-ux-pro-max/repo/.claude/skills/ui-ux-pro-max/scripts/search.py 'fintech dashboard' --domain color -n 2; touch /opt/skills/x 2>&1" }]] });
    const out = toolResults().at(-1);
    expect(out).toContain("Result");
    expect(out).toContain("Read-only file system");
  });
  await check("skills: codegraph indexes and queries code in the sandbox", async () => {
    await newChat();
    await send("graph", { calls: [["write_file", { path: "proj/math.ts", content: "export function addNumbers(a: number, b: number) { return a + b; }\nexport function main() { return addNumbers(1, 2); }\n" }], ["run_command", { command: "cd proj && /opt/skills/codegraph/node_modules/.bin/codegraph init . >/dev/null 2>&1; /opt/skills/codegraph/node_modules/.bin/codegraph callers addNumbers" }]] });
    expect(toolResults().at(-1)).toContain("main");
  });
  await check("skills: uninstall deletes the folder; '/' offers to install it again", async () => {
    await go("/skills");
    await card("humanizer").getByRole("button", { name: "Uninstall" }).click();
    await dialog.getByRole("button", { name: "Uninstall" }).click();
    await expect(page.getByText("9 installed")).toBeVisible();
    expect(await skillFolders()).not.toContain("humanizer");
    await page.reload();
    await expect(page.getByText("9 installed")).toBeVisible();
    await newChat(); await mode("Ask"); await send("/humanizer again");
    expect(system()).not.toContain("- humanizer (");
    expect(system()).not.toContain('<skill id="humanizer/');
    await expect(log.locator("[data-skill]")).toHaveCount(0);
    await composer.pressSequentially("/huma");
    await expect(options.first()).toContainText("Click to install");
    await options.first().click();
    await expect.poll(skillFolders, { timeout: 120_000 }).toContain("humanizer");
    await expect(options.first()).not.toContainText("Click to install");
  });
  await check("skills: add your own by upload and by repository link", async () => {
    await go("/skills");
    await page.getByRole("button", { name: "Add skill" }).click();
    await page.getByLabel("Skill file").setInputFiles({ name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.from("---\nname: my-upload\ndescription: Test skill.\n---\n\nUPLOAD-RULE-31\n") });
    await expect(page.getByText("my-upload installed")).toBeVisible();
    await page.getByRole("button", { name: "Add skill" }).click();
    await page.getByLabel("Repository link").fill("https://github.com/obra/superpowers/tree/main/skills/brainstorming");
    await page.getByRole("button", { name: "Install from link" }).click();
    await expect(page.getByText("superpowers installed").or(page.getByText("12 installed")).first()).toBeVisible({ timeout: 120_000 });
    expect(await skillFolders()).toEqual(expect.arrayContaining(["brainstorming", "custom-my-upload"]));
    await newChat(); await send("/my-upload now");
    expect(system()).toContain("UPLOAD-RULE-31");
  });
  await check("skills: asking in chat installs from a link, after approval", async () => {
    await newChat();
    await send("install skill ini dong https://github.com/obra/superpowers/tree/main/skills/writing-plans", { calls: [["install_skill", { url: "https://github.com/obra/superpowers/tree/main/skills/writing-plans" }]], answer: "Allow" });
    expect(toolResults().at(-1)).toContain('Installed "writing-plans"');
    expect(await skillFolders()).toContain("writing-plans");
    await send("remove that skill", { calls: [["remove_skill", { pack: "writing-plans" }]], answer: "Allow" });
    expect(await skillFolders()).not.toContain("writing-plans");
  });

  await check("mcp: add a command server, test it, and let the model use it", async () => {
    await settings("mcp");
    await page.getByRole("button", { name: "Add server" }).click();
    await page.getByLabel("Server name").fill("calc");
    await page.getByRole("tab", { name: "Command" }).click();
    await page.getByLabel("Command").last().fill(process.execPath);
    await page.getByLabel("Arguments").fill(path.resolve("tests/fixtures-mcp-server.mjs"));
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("Connected — 1 tools available")).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "/tmp/mcp.png" });
    await newChat(); await mode("Ask");
    await send("add numbers", { calls: [["mcp_calc_add", { a: 20, b: 22 }]], answer: "Allow" });
    expect(toolResults().at(-1)).toContain("sum=42");
    await page.reload();
    await settings("mcp");
    await expect(page.getByLabel("Server name")).toHaveValue("calc");
    await page.getByRole("switch", { name: "Enable calc" }).click();
    await newChat(); await send("without mcp");
    expect(toolNames()).not.toContain("mcp_calc_add");
  });

  await check("projects: instructions and attached files reach the model", async () => {
    await go("/projects");
    await page.getByRole("button", { name: /New project/ }).first().click();
    await dialog.getByPlaceholder("e.g. Launch planning").fill("Apollo");
    await dialog.getByRole("textbox").last().fill("PROJECT-RULE-77");
    await dialog.getByRole("button", { name: /Create/ }).click();
    await page.waitForTimeout(500);
    if (!page.url().includes("/projects/")) await page.getByRole("link", { name: /Apollo/ }).or(page.getByRole("button", { name: /Apollo/ })).first().click();
    await page.getByRole("tab", { name: /Files/ }).click();
    await page.getByRole("button", { name: "hello.txt" }).click();
    await page.getByRole("tab", { name: /Chats/ }).click();
    await page.getByRole("button", { name: /New chat|Start/ }).last().click();
    await send("project check");
    expect(system()).toContain("PROJECT-RULE-77");
    expect(system()).toContain("tool-wrote-this");
  });
  await check("agents: run uses its instructions, skills and tools; activity records it", async () => {
    await go("/agents");
    await page.getByRole("button", { name: "New agent" }).first().click();
    await dialog.getByRole("textbox").first().fill("Runner");
    await dialog.getByPlaceholder(/How should this/).fill("AGENT-RULE-5");
    await dialog.getByRole("switch", { name: "Terminal" }).click();
    await page.getByRole("button", { name: "Create agent" }).click();
    await page.getByRole("button", { name: /^Run/ }).first().click();
    queue = [["run_command", { command: "echo agent-ran" }]];
    await dialog.getByRole("textbox").fill("do the job");
    await dialog.getByRole("button", { name: /Run|Start/ }).click();
    await expect(page.getByText(/Report saved to agents\/[\w-]+\/runner-report/)).toBeVisible({ timeout: 20_000 });
    expect(system()).toContain("AGENT-RULE-5");
    expect(system()).toContain("Installed skills");
    await go("/activity");
    await expect(page.getByText("Runner").first()).toBeVisible();
    await page.getByRole("button", { name: /Clear/ }).click();
    await expect(page.getByText("No agent activity yet")).toBeVisible();
  });
  await check("addresses: clean URLs that survive a reload, and old links still work", async () => {
    await newChat(); await mode("Ask"); await send("address-subject");
    await expect(page).toHaveURL(/\/conversation\/[^/#]+$/);
    const conversation = page.url();
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByText("address-subject").first()).toBeVisible();
    await expect(page).toHaveURL(conversation);
    for (const [from, to] of [["/files", "/files"], ["/skill", "/skills"], ["/setting/provider", "/settings/provider"], ["/#/files", "/files"]]) {
      await page.goto(base + from);
      await expect(page).toHaveURL(base.replace(/\/$/, "") + to);
    }
    await expect(page.getByRole("heading", { name: "Files" }).first()).toBeVisible();
    await page.getByRole("link", { name: "Skills" }).first().click();
    await expect(page).toHaveURL(/\/skills$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/files$/);
  });
  await check("sidebar: rename, pin, search, export, delete with confirmation", async () => {
    await newChat(); await mode("Ask"); await send("sidebar-subject");
    const options = () => page.getByRole("button", { name: /^Options for/ }).filter({ visible: true }).first();
    await options().click({ force: true });
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Rename conversation" }).fill("Renamed chat");
    await page.keyboard.press("Enter");
    const row = page.getByRole("button", { name: "Options for Renamed chat" });
    await row.click({ force: true });
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await expect(page.getByText("Pinned")).toBeVisible();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: "/tmp/pin.png" });
    await expect(page.getByRole("button", { name: "Options for Renamed chat" })).toHaveCount(1);
    await row.click({ force: true });
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Export as Markdown" }).click();
    expect((await download).suggestedFilename()).toBe("Renamed-chat.md");
    await page.keyboard.press("Control+k");
    await page.getByRole("textbox", { name: "Search conversations" }).fill("sidebar-subject");
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await row.click({ force: true });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);
  });
  await check("appearance: theme persists after reload; shortcuts work", async () => {
    await settings("appearance");
    await page.getByText("Light", { exact: true }).click();
    await page.waitForTimeout(1200);
    await page.reload();
    await expect(page.getByLabel("Collapse sidebar").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(false);
    await page.keyboard.press("Control+b");
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Control+Shift+O");
    await expect(composer).toBeVisible();
  });
  await check("security: clear conversations", async () => {
    await settings("security");
    await page.getByRole("button", { name: "Clear conversations" }).click();
    await dialog.getByRole("button", { name: "Clear" }).click();
    await expect(page.getByRole("button", { name: /^Options for/ })).toHaveCount(0);
  });

  expect(problems).toEqual([]);
} catch (error) {
  results.push(["FAIL", `run aborted: ${error.message}`]);
} finally {
  for (const [status, name] of results) console.log(status.padEnd(4), name);
  const failed = results.filter(([s]) => s !== "ok").length;
  console.log(`${results.length - failed}/${results.length} passed`);
  if (failed) process.exitCode = 1;
  await browser?.close();
  app.kill("SIGTERM");
  await new Promise((resolve) => app.once("exit", resolve));
  provider.closeAllConnections();
  provider.close();
  await rm(dataDir, { recursive: true, force: true });
}
