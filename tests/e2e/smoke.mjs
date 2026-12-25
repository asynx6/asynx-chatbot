// End-to-end test of the production build. Run `npm run build` first.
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
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "test-model" }] }));
    const { messages, tools } = JSON.parse(raw);
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const asking = tools?.find((t) => t.function.name === "ask_agent");
    const lead = messages[0].content.includes('You are the agent "Lead"');
    if (asking && lead && messages.at(-1).role !== "tool") {
      const agent_id = /(a-[a-z0-9-]+) \(Calculator\)/.exec(asking.function.description)[1];
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c2", function: { name: "ask_agent", arguments: JSON.stringify({ agent_id, message: "Add the numbers up to 100" }) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    } else if (!lead && tools?.some((t) => t.function.name === "run_command") && messages.at(-1).role !== "tool") {
      const command = "printf 'print(sum(range(101)))\\n' > total.py && python3 total.py";
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "run_command", arguments: JSON.stringify({ command }) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: messages.at(-1).role === "tool" ? "Ran it in the sandbox: **5050**." : "Hello from the connected model." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
const providerUrl = `http://127.0.0.1:${provider.address().port}/v1`;

const dataDir = await mkdtemp(path.join(tmpdir(), "asx-e2e-"));
const app = spawn(process.execPath, ["scripts/start.mjs"], {
  env: { PATH: process.env.PATH, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_PRIVATE_PROVIDER_URLS: "true", ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}) },
  stdio: ["ignore", "ignore", "inherit"],
});

let browser;
let page;
try {
  await expect.poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, { timeout: 30_000 }).toBe(200);
  // E2E_BROWSER_PATH overrides the Playwright-managed browser (install with: npx playwright install chromium).
  browser = await playwright.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
  page = await browser.newPage({ viewport: { width: 1366, height: 850 }, locale: "en-US", colorScheme: "dark", reducedMotion: "reduce" });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const go = (hash) => page.evaluate((h) => { window.history.pushState(null, "", h); window.dispatchEvent(new window.PopStateEvent("popstate")); }, hash);
  const composer = page.getByRole("textbox", { name: "Message" });
  const send = async (text) => { await composer.fill(text); await composer.press("Enter"); };
  const log = page.getByRole("log", { name: "Conversation" });

  await page.goto(base);
  // A new account starts empty: no sample chats, files, projects or agents.
  await expect(page.getByText("No model connected.")).toBeVisible();
  await expect(page.getByText(/demo/i)).toHaveCount(0);
  await shot("home");
  await go("/files");
  await expect(page.getByText("No files yet")).toBeVisible();
  await go("/projects");
  await expect(page.getByText("No projects yet")).toBeVisible();
  await go("/");
  await send("Anyone there?");
  await expect(log.getByText("No model is connected. Add one in Settings > Models.")).toBeVisible();

  // Connect a provider in Settings.
  await go("/settings/models");
  await page.getByRole("button", { name: /Custom endpoint/ }).first().click();
  await page.getByLabel("Base URL").fill(providerUrl);
  await page.getByLabel("Models").fill("test-model");
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Connection successful")).toBeVisible();
  await page.getByRole("switch", { name: "Enable Custom endpoint" }).click();
  await page.getByLabel("Default model").selectOption("custom::test-model");
  await expect(page.getByText(/demo/i)).toHaveCount(0);
  await go("/skills");
  // Skills are only downloaded when the user installs them.
  await expect(page.getByText("0 installed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Install", exact: true })).toHaveCount(10);
  await shot("skills");

  await go("/");
  await send("Say hello");
  await expect(log.getByText("Hello from the connected model.")).toBeVisible();

  // Agent mode: the command needs permission, runs in the sandbox and leaves a file behind.
  await page.getByRole("button", { name: /^(Ask|Mode)/ }).first().click();
  await page.getByRole("menuitem", { name: /Agent/ }).or(page.getByRole("menuitemcheckbox", { name: /Agent/ })).or(page.getByRole("menuitemradio", { name: /Agent/ })).click();
  await send("Add the numbers up to 100");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("run the command");
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(log.getByText("5050")).toBeVisible({ timeout: 20_000 });
  await shot("agent-mode");

  await go("/files");
  await expect(page.getByRole("button", { name: "Open total.py" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "upload.txt", mimeType: "text/plain", buffer: Buffer.from("uploaded text\n") });
  await expect(page.getByRole("button", { name: "Open upload.txt" })).toBeEnabled();
  await page.getByRole("button", { name: "Options for upload.txt" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("File name").fill("renamed.txt");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open renamed.txt" })).toBeVisible();
  await shot("files");

  await go("/terminal");
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  await terminal.fill("python3 total.py && cat renamed.txt");
  await terminal.press("Enter");
  await expect(page.getByRole("log").getByText("uploaded text")).toBeVisible();
  await expect(page.getByRole("log").getByText("5050")).toBeVisible();
  await shot("terminal");

  await go("/files");
  await page.getByRole("button", { name: "Options for renamed.txt" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "Open renamed.txt" })).toHaveCount(0);

  // An agent with a connected model runs on the server and saves its report.
  await go("/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  await page.getByRole("dialog").getByRole("textbox").first().fill("Calculator");
  await page.getByRole("dialog").locator("select").selectOption("custom::test-model");
  await page.getByRole("dialog").getByRole("switch", { name: "Terminal" }).click();
  await page.getByRole("button", { name: "Create agent" }).click();
  await page.getByRole("button", { name: /^Run/ }).first().click();
  await page.getByRole("dialog").getByRole("textbox").fill("Add the numbers up to 100");
  await page.getByRole("dialog").getByRole("button", { name: /Run|Start/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText(/Report saved to agents\/[\w-]+\/calculator-report/)).toBeVisible({ timeout: 20_000 });
  await shot("agent-run");

  // Everything is still there after a reload.
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.getByText(/Report saved to agents\/[\w-]+\/calculator-report/)).toBeVisible();
  await go("/settings/models");
  await expect(page.getByLabel("Default model")).toHaveValue("custom::test-model");
  await page.getByText("Say hello").first().click();
  await expect(log.getByText("Hello from the connected model.")).toBeVisible();

  // Agents have an ID and can ask each other for help.
  await go("/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  await page.getByRole("dialog").getByRole("textbox").first().fill("Lead");
  await page.getByRole("dialog").locator("select").selectOption("custom::test-model");
  await page.getByRole("button", { name: "Create agent" }).click();
  await expect(page.getByRole("button", { name: "Copy agent ID" })).toBeVisible();
  await page.getByRole("button", { name: /^Run/ }).first().click();
  await page.getByRole("dialog").getByRole("textbox").fill("Get the total from Calculator");
  await page.getByRole("dialog").getByRole("button", { name: /Run|Start/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText(/Report saved to agents\/[\w-]+\/lead-report/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Asking Calculator").first()).toBeVisible();
  await expect(page.getByText("Calculator · Running command").first()).toBeVisible();
  await shot("agent-team");

  // Research needs no search key and starts empty.
  await go("/research");
  await expect(page.getByText("searches with its own browser", { exact: false })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  await go("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot("mobile");

  expect(problems).toEqual([]);
  console.log("e2e smoke test passed");
} catch (error) {
  if (shots && page) await page.screenshot({ path: path.join(shots, "failure.png") });
  throw error;
} finally {
  await browser?.close();
  app.kill("SIGTERM");
  await new Promise((resolve) => app.once("exit", resolve));
  provider.closeAllConnections();
  provider.close();
  await rm(dataDir, { recursive: true, force: true });
}
