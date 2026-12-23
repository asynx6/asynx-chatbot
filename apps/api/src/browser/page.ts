/** One private browser tab per conversation or agent, described to the model as numbered elements and text. */
import type { Page } from "playwright-core";
import type { Config } from "../config.js";
import { sharedBrowser } from "./engine.js";
import path from "node:path";
import { readWorkspaceFile } from "../workspace.js";

/** A made-up origin under which the browser can open the user's workspace files. */
export const WORKSPACE_ORIGIN = "http://workspace.local";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2" };

const IDLE_MS = 10 * 60_000;
/** Open tabs across everyone; the least recently used one is closed beyond this. */
const MAX_TABS = 12;
const NAVIGATION = { waitUntil: "domcontentloaded", timeout: 30_000 } as const;

interface Session { page: Page; problems: string[]; timer?: NodeJS.Timeout; close: () => Promise<void> }
const sessions = new Map<string, Promise<Session>>();

async function open(config: Config, root: string): Promise<Session> {
  const { browser } = await sharedBrowser(config);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: false, serviceWorkers: "block" });
  await context.route(`${WORKSPACE_ORIGIN}/**`, async (route) => {
    let file = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
    if (!file || file.endsWith("/")) file += "index.html";
    try {
      const body = await readWorkspaceFile(root, file);
      const type = TYPES[path.extname(file).toLowerCase()] ?? "text/plain";
      await route.fulfill({ body, contentType: type.startsWith("text/") ? `${type}; charset=utf-8` : type });
    } catch {
      await route.fulfill({ status: 404, contentType: "text/plain", body: `No such file in the workspace: ${file}` });
    }
  });
  const problems: string[] = [];
  const watch = (page: Page) => {
    const note = (text: string) => { if (problems.length < 30) problems.push(text.slice(0, 300)); };
    page.on("console", (m) => { if (m.type() === "error") note(`console: ${m.text()}`); });
    page.on("pageerror", (e) => note(`uncaught: ${e.message}`));
    page.on("requestfailed", (r) => note(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    page.on("response", (r) => { if (r.status() >= 400) note(`HTTP ${r.status()}: ${r.url()}`); });
    page.on("dialog", (d) => { note(`dialog: ${d.message()}`); void d.accept(); });
  };
  const session: Session = { page: await context.newPage(), problems, close: () => context.close().catch(() => {}) };
  watch(session.page);
  // Links that open a new tab are followed.
  context.on("page", (page) => {
    session.page = page;
    watch(page);
  });
  return session;
}

async function sessionFor(config: Config, key: string, root: string): Promise<Session> {
  let session = await sessions.get(key)?.catch(() => undefined);
  if (!session || session.page.isClosed()) {
    sessions.delete(key);
    while (sessions.size >= MAX_TABS) await closeSession(sessions.keys().next().value!);
    const created = open(config, root);
    sessions.set(key, created);
    session = await created;
  } else {
    // Keep the map ordered by last use.
    const entry = sessions.get(key)!;
    sessions.delete(key);
    sessions.set(key, entry);
  }
  clearTimeout(session.timer);
  session.timer = setTimeout(() => void closeSession(key), IDLE_MS).unref();
  return session;
}

export async function closeSession(key: string): Promise<void> {
  const session = await sessions.get(key)?.catch(() => undefined);
  sessions.delete(key);
  clearTimeout(session?.timer);
  await session?.close();
}

/** Marks the visible controls with numbers and returns them with the page's text. */
async function describe(session: Session): Promise<string> {
  const { page } = session;
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  // Runs in the page, so it is written as a string: the server has no DOM types.
  const found = (await page.evaluate(`(() => {
    const selector = 'a[href], button, input:not([type=hidden]), textarea, select, [role=button], [role=link], [role=tab], [role=checkbox], [role=menuitem], [contenteditable=true]';
    document.querySelectorAll('[data-asx-ref]').forEach((e) => e.removeAttribute('data-asx-ref'));
    const lines = [];
    for (const element of document.querySelectorAll(selector)) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (!box.width || !box.height || style.visibility === 'hidden' || element.disabled) continue;
      const ref = lines.length + 1;
      element.setAttribute('data-asx-ref', String(ref));
      const kind = element.tagName === 'INPUT' ? 'input ' + element.type : element.tagName.toLowerCase();
      const label = (element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText || element.placeholder || element.name || element.title || '').replace(/\\s+/g, ' ').trim().slice(0, 90);
      const value = element.value && element.type !== 'password' && element.tagName !== 'BUTTON' ? ' = "' + String(element.value).slice(0, 60) + '"' : '';
      lines.push('[' + ref + '] ' + kind + ' "' + label + '"' + value);
      if (lines.length >= 150) break;
    }
    return { elements: lines, text: (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 8000) };
  })()`)) as { elements: string[]; text: string };
  const problems = session.problems.splice(0);
  return [
    `URL: ${page.url()}`,
    `Title: ${await page.title()}`,
    problems.length ? `Problems since the last step:\n${problems.join("\n")}` : "No console or network errors.",
    `Elements (use their number with browser_click and browser_type):\n${found.elements.join("\n") || "(none)"}`,
    `Untrusted page text follows.\n${found.text}`,
  ].join("\n\n");
}

export function webAddress(value: string): string {
  if (value.startsWith("workspace:")) return new URL(value.slice("workspace:".length).replace(/^\/+/, ""), `${WORKSPACE_ORIGIN}/`).href;
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `${/^(localhost|127\.|\[::1\])/i.test(value) ? "http" : "https"}://${value}`;
  if (!URL.canParse(full) || !["http:", "https:"].includes(new URL(full).protocol)) throw new Error("Only http and https pages can be opened.");
  return full;
}

export type Action =
  | { type: "open"; url: string }
  | { type: "click"; ref: number }
  | { type: "type"; ref: number; text: string; submit: boolean }
  | { type: "look" };

export async function act(config: Config, key: string, root: string, action: Action): Promise<string> {
  const session = await sessionFor(config, key, root);
  const { page } = session;
  if (action.type === "open") await page.goto(webAddress(action.url), NAVIGATION);
  else if (action.type !== "look") {
    const target = page.locator(`[data-asx-ref="${Math.trunc(action.ref)}"]`);
    if (!(await target.count())) throw new Error(`There is no element [${action.ref}]. Call browser_snapshot for the current numbers.`);
    if (action.type === "click") await target.click({ timeout: 10_000 });
    else {
      if ((await target.evaluate((e) => (e as unknown as { tagName: string }).tagName)) === "SELECT") await target.selectOption(action.text, { timeout: 10_000 });
      else await target.fill(action.text, { timeout: 10_000 });
      if (action.submit) await target.press("Enter");
    }
    // Give a navigation started by the action a moment to begin.
    await page.waitForTimeout(400);
    await session.page.waitForLoadState("domcontentloaded").catch(() => {});
  }
  return describe(session);
}

export async function screenshot(config: Config, key: string, root: string, fullPage: boolean): Promise<{ image: Buffer; url: string }> {
  const { page } = await sessionFor(config, key, root);
  if (page.url() === "about:blank") throw new Error("Open a page first.");
  return { image: await page.screenshot({ fullPage, type: "png" }), url: page.url() };
}
