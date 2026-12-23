// Starts AsynxChat the way `npm run start:local` does and checks the terminal on this computer.
// Run `npm run build` first. Works on Linux, macOS and Windows.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect } from "@playwright/test";

const PORT = 3197;
const base = `http://127.0.0.1:${PORT}`;
const windows = process.platform === "win32";
const dataDir = await mkdtemp(path.join(tmpdir(), "asx-host-"));
const app = spawn(process.execPath, ["scripts/local.mjs"], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir }, stdio: ["ignore", "ignore", "inherit"] });
let browser;
const failures = [];
try {
  await expect.poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, { timeout: 60_000 }).toBe(200);
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(`${base}/settings/permissions`);
  await page.getByLabel("Write files").selectOption("allow");
  page.on("response", async (r) => {
    if (r.url().includes("/api/skills/") && !r.ok()) failures.push(await r.text());
  });
  // Installing clones a repository (and for CodeGraph runs npm) on this computer.
  await page.evaluate(() => { window.history.pushState(null, "", "/skills"); window.dispatchEvent(new window.PopStateEvent("popstate")); });
  for (const id of ["humanizer", "codegraph"]) {
    const card = page.locator(`[data-pack="${id}"]`);
    await card.getByRole("button", { name: "Install", exact: true }).click();
    await expect(card.getByRole("button", { name: "Uninstall" })).toBeVisible({ timeout: 300_000 });
  }
  const [user] = await readdir(path.join(dataDir, "skills"));
  const codegraph = path.join(dataDir, "skills", user, "codegraph", "node_modules", ".bin", windows ? "codegraph.cmd" : "codegraph").replaceAll("\\", "/");
  await page.locator('[data-pack="humanizer"]').getByRole("button", { name: "Uninstall" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Uninstall" }).click();
  await expect.poll(() => readdir(path.join(dataDir, "skills", user))).toEqual(["codegraph"]);
  await page.evaluate(() => { window.history.pushState(null, "", "/terminal"); window.dispatchEvent(new window.PopStateEvent("popstate")); });
  await expect(page.getByText(`This computer · ${windows ? "Windows · PowerShell" : process.platform === "darwin" ? "macOS · bash" : "Linux · bash"}`)).toBeVisible();
  const input = page.getByRole("textbox", { name: "Terminal input" });
  const run = async (command, expected) => {
    const done = page.waitForResponse((r) => r.url().endsWith("/api/terminal"), { timeout: 60_000 });
    await input.fill(command);
    await input.press("Enter");
    await done;
    if (expected) await expect(page.getByRole("log")).toContainText(expected);
  };
  await run(windows ? "New-Item -ItemType Directory project | Out-Null" : "mkdir project");
  await run("cd project");
  await run('node -e "require(\'fs\').writeFileSync(\'made.txt\', \'from-the-terminal\')"');
  await run(windows ? "Get-Content made.txt" : "cat made.txt", "from-the-terminal");
  await run("git --version", "git version");
  await run(windows ? `& "${codegraph}" --version` : `"${codegraph}" --version`, "1.6.7");
  await expect(page.getByTitle(/project$/)).toBeVisible();
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, "terminal-local.png") });
  console.log("host terminal: passed");
} catch (error) {
  // Shown as an annotation on GitHub Actions.
  if (process.env.GITHUB_ACTIONS) {
    const shown = browser ? await browser.contexts()[0]?.pages()[0]?.locator("body").innerText().catch(() => "") : "";
    console.log(`::error::${`${error.message}\n--- server ---\n${failures?.join("\n")}\n--- page ---\n${(shown ?? "").slice(-1500)}`.replaceAll("%", "%25").replaceAll("\r", "").replaceAll("\n", "%0A")}`);
  }
  throw error;
} finally {
  await browser?.close();
  app.kill("SIGTERM");
  await new Promise((resolve) => (app.exitCode === null ? app.once("exit", resolve) : resolve()));
  await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {});
}
