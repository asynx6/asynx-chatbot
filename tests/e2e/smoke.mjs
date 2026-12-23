// End-to-end smoke test against the production build. Run `npm run build` first.
// Uses a local stand-in model provider; no external service is contacted.
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium as playwright, expect } from "@playwright/test";

const PORT = 3199;
const base = `http://127.0.0.1:${PORT}`;
const shots = process.env.SCREENSHOT_DIR;

const provider = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "demo-model" }] }));
    const { messages, tools } = JSON.parse(raw);
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (tools && messages.at(-1).role !== "tool") {
      const command = "printf 'print(sum(range(101)))\\n' > total.py && python3 total.py";
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "run_command", arguments: JSON.stringify({ command }) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    } else {
      const content = tools
        ? "I created `total.py` and ran it in the sandbox. The result is **5050**."
        : "Here is a small function:\n\n```js\nconst add = (a, b) => a + b;\n```\n\n| Input | Output |\n| --- | --- |\n| 1, 2 | 3 |";
      send({ choices: [{ delta: { content } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 42, completion_tokens: 30 } });
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
const providerUrl = `http://127.0.0.1:${provider.address().port}/v1`;

const dataDir = await mkdtemp(path.join(tmpdir(), "asx-e2e-"));
const app = spawn(process.execPath, ["scripts/start.mjs"], {
  env: { PATH: process.env.PATH, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_PRIVATE_PROVIDER_URLS: "true" },
  stdio: ["ignore", "ignore", "inherit"],
});

let browser;
let page;
try {
  await expect.poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, { timeout: 30_000 }).toBe(200);
  // E2E_BROWSER_PATH overrides the Playwright-managed browser (install with: npx playwright install chromium).
  browser = await playwright.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
  page = await browser.newPage({ viewport: { width: 1366, height: 800 }, locale: "en-US", reducedMotion: "reduce" });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("401")) problems.push(m.text()); });
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const noOverflow = async () => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // A browser that drops the session cookie must get an explanation, not a silent failure.
  const blocked = await browser.newPage({ locale: "en-US" });
  await blocked.route("**/api/me", (route) => route.fulfill({ status: 401, json: { code: "unauthorized" } }));
  await blocked.goto(base);
  await blocked.getByRole("button", { name: "No account yet? Create one" }).click();
  await blocked.getByLabel("Email").fill("blocked@example.com");
  await blocked.getByLabel("Password").fill("correct horse battery");
  await blocked.getByRole("button", { name: "Create account" }).click();
  await expect(blocked.getByRole("link", { name: "Open in a new tab" })).toBeVisible();
  await blocked.close();

  await page.goto(base);
  await page.getByRole("button", { name: "No account yet? Create one" }).click();
  await page.getByLabel("Email").fill("demo@example.com");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Manage providers" }).click();
  await page.getByRole("button", { name: "Add provider" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Local demo");
  await page.getByLabel("Base URL").fill(providerUrl);
  await page.getByLabel("Default model ID").fill("demo-model");
  await page.getByText("Parameters and capabilities").click();
  await page.getByLabel("Temperature").fill("0.4");
  await page.getByText("Model list").click();
  await page.getByRole("button", { name: "Add model" }).click();
  await page.getByLabel("Model ID", { exact: true }).fill("demo-model");
  await page.getByLabel("Input price").fill("1");
  await page.getByLabel("Output price").fill("2");
  await shot("provider-form");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByText("Parameters and capabilities").click();
  await expect(page.getByLabel("Temperature")).toHaveValue("0.4");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByRole("status")).toContainText("1 models available");

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("heading", { name: "What are we working on?" })).toBeVisible();
  const composer = page.getByLabel("Message AsynxChat", { exact: false });
  await composer.fill("Show me an add function");
  await composer.press("Enter");
  await expect(page.locator(".code-block")).toBeVisible();
  await expect(page.getByText("42 input / 30 output tokens")).toBeVisible();
  await noOverflow();
  await page.getByRole("button", { name: "Choose model" }).click();
  await page.getByRole("button", { name: "Favorite model" }).click();
  await expect(page.getByRole("button", { name: "Favorite model" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Done" }).click();
  await shot("chat");

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("heading", { name: "What are we working on?" })).toBeVisible();
  await page.getByRole("tab", { name: "Agent" }).click();
  await composer.fill("Write a script that sums 0 to 100 and run it");
  await composer.press("Enter");
  await page.getByRole("button", { name: "Approve once" }).click();
  await expect(page.getByText("The result is")).toBeVisible();
  await page.locator(".tool-step > button").click();
  await expect(page.locator(".step-output")).toContainText("5050");
  await page.getByRole("button", { name: "Workspace", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Workspace" }).getByRole("button", { name: /total\.py/ })).toBeVisible();
  await page.getByRole("tab", { name: "Terminal" }).click();
  // Interactive shell on a real pseudo-terminal (the screen reader tree holds the visible text).
  await page.getByRole("button", { name: "Start shell" }).click();
  await expect(page.locator(".xterm-accessibility-tree")).toContainText("~#");
  await page.keyboard.type("python3 total.py\n");
  await expect(page.locator(".xterm-accessibility-tree")).toContainText("5050");
  await shot("agent");
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  await page.getByRole("tab", { name: "Checkpoints" }).click();
  await page.getByRole("button", { name: "Show changes" }).click();
  await expect(page.locator(".diff")).toContainText("total.py");

  // Install a skill and run its script in a throwaway sandbox.
  await page.getByRole("link", { name: "Skills" }).click();
  await page.getByRole("button", { name: "New skill" }).click();
  await page.getByLabel("Name (a-z, 0-9, -)").fill("greeter");
  await page.getByLabel("Description").fill("Greets people");
  await page.getByRole("textbox", { name: "Instructions" }).fill("Run the script.");
  await page.getByLabel("run_command").check();
  await page.getByRole("button", { name: "Add file" }).click();
  await page.getByLabel("File name").fill("hello.sh");
  await page.getByLabel("File content").fill("echo skill-ran-ok");
  await page.getByRole("button", { name: "Install" }).click();
  await page.getByRole("button", { name: "Test hello.sh" }).click();
  await expect(page.locator(".skill-output")).toContainText("skill-ran-ok");
  await shot("skills");

  // A project with an attachment, a pinned message, a branch and per-conversation instructions.
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Project instructions").fill("Keep answers short.");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Website" }).click();
  await page.getByRole("button", { name: "New chat in project" }).click();
  await expect(page.getByRole("heading", { name: "What are we working on?" })).toBeVisible();
  await page.getByRole("tab", { name: "Chat" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from("Launch on Friday") });
  await expect(page.locator(".composer .attachments")).toContainText("brief.txt");
  await composer.fill("Summarise the brief");
  await composer.press("Enter");
  await expect(page.locator(".message .attachments")).toContainText("brief.txt");
  await expect(page.getByText("42 input / 30 output tokens")).toBeVisible();
  await page.locator(".message").last().getByRole("button", { name: "Pin", exact: true }).click();
  await page.getByRole("button", { name: "Show pinned messages only" }).click();
  await expect(page.locator(".message")).toHaveCount(1);
  await page.getByRole("button", { name: "Show pinned messages only" }).click();
  const source = page.url();
  await page.locator(".message").last().getByRole("button", { name: "Branch" }).click();
  await expect(page).not.toHaveURL(source);
  await expect(page.locator(".message")).toHaveCount(2);
  await page.getByLabel("Conversation menu").click();
  await page.getByRole("menuitem", { name: "Conversation settings" }).click();
  await page.getByLabel("Instructions for this conversation").fill("Use British spelling.");
  await shot("project-chat");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("menuitem", { name: "Export Markdown" })).toBeHidden();
  await page.setViewportSize({ width: 360, height: 780 });
  await noOverflow();
  await shot("project-chat-mobile");
  await page.getByLabel("Conversation menu").click();
  const menu = await page.getByRole("menuitem", { name: "Rename" }).boundingBox();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(360);
  await shot("menu-mobile");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1366, height: 800 });

  await page.getByRole("link", { name: "Usage" }).click();
  await expect(page.locator("tbody")).toContainText("≈ $");
  await noOverflow();
  await shot("usage");

  // A saved agent limits the tools of its run, and the activity log records what happened.
  await page.getByRole("link", { name: "Agents" }).click();
  await page.getByRole("button", { name: "New agent" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Scripter");
  await page.getByRole("switch", { name: "Terminal" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("textbox", { name: "Task" }).fill("Sum 0 to 100");
  await page.getByRole("button", { name: "Start run" }).click();
  await page.getByRole("button", { name: "Approve once" }).click();
  await expect(page.getByText("The result is")).toBeVisible();
  await page.getByRole("link", { name: "Agents" }).click();
  await expect(page.getByText("1 run", { exact: true })).toBeVisible();
  await noOverflow();
  await shot("agents");
  await page.getByRole("link", { name: "Activity" }).click();
  await expect(page.locator(".activity-list")).toContainText("Tool approved");
  await shot("activity");
  for (const [link, heading] of [["Files", "Files"], ["Terminal", "Terminal"], ["Research", "Research"]]) {
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await noOverflow();
    await shot(link.toLowerCase());
  }

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await shot("settings-dark");
  await page.getByLabel("Language").selectOption("id");
  await expect(page.getByRole("heading", { name: "Pengaturan" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Tersimpan"); // saved on the server before reloading
  await page.reload();
  await expect(page.getByRole("heading", { name: "Pengaturan" })).toBeVisible();
  await shot("settings-id");

  for (const width of [360, 390, 768, 1920]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`${base}/`);
    await expect(page.getByRole("heading", { name: "Apa yang akan kita kerjakan?" })).toBeVisible();
    await noOverflow();
  }
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("button", { name: "Buka/tutup menu" }).click();
  await page.getByRole("link", { name: "Show me an add function" }).click();
  await expect(page.locator(".code-block")).toBeVisible();
  await noOverflow();
  await shot("mobile-id");

  expect(problems).toEqual([]);
  console.log("E2E smoke test passed");
} catch (error) {
  // Surface the failure as a GitHub Actions annotation.
  if (process.env.GITHUB_ACTIONS) {
    const state = page ? `\nURL: ${page.url()}\n${(await page.locator("body").innerText()).slice(0, 1200)}` : "";
    const message = `${String(error.stack ?? error).slice(0, 1500)}${state}`.replaceAll("%", "%25").replaceAll("\r", "").replaceAll("\n", "%0A");
    console.log(`::error title=E2E smoke test::${message.slice(0, 3000)}`);
  }
  throw error;
} finally {
  await browser?.close();
  if (app.exitCode === null) {
    const exited = new Promise((resolve) => app.once("exit", resolve));
    app.kill("SIGTERM");
    await exited;
  }
  provider.closeAllConnections();
  provider.close();
  await rm(dataDir, { recursive: true, force: true });
}
