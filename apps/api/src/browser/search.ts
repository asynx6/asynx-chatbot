/** Web search: SearXNG, then Tavily, then the server's browser reading a public search engine. */
import type { Config } from "../config.js";
import type { SafeFetch } from "../ssrf.js";
import type { Page } from "../web.js";
import { sharedBrowser } from "./engine.js";

interface Engine { url: string; item: string; link: string; snippet: string }

const ENGINES: Engine[] = [
  { url: "https://html.duckduckgo.com/html/?q={q}", item: ".result:not(.result--ad)", link: "a.result__a", snippet: ".result__snippet" },
  { url: "https://www.bing.com/search?q={q}", item: "li.b_algo", link: "h2 a", snippet: ".b_caption p, p" },
  { url: "https://search.brave.com/search?q={q}", item: '.snippet[data-type="web"]', link: "a", snippet: ".snippet-description, .content" },
];

/** Search engines wrap result links in a redirect of their own. */
export function unwrapLink(href: string): string | undefined {
  if (!URL.canParse(href)) return undefined;
  const url = new URL(href);
  if (url.hostname.endsWith("duckduckgo.com")) {
    const target = url.searchParams.get("uddg");
    return target && /^https?:/i.test(target) ? target : undefined;
  }
  if (url.hostname.endsWith("bing.com") && url.pathname.startsWith("/ck/")) {
    const encoded = url.searchParams.get("u")?.slice(2);
    const target = encoded ? Buffer.from(encoded, "base64url").toString("utf8") : "";
    return /^https?:/i.test(target) ? target : undefined;
  }
  return /^https?:$/.test(url.protocol) ? url.href : undefined;
}

/** Drops tracking parameters, fragments and a leading www, so the same page is one source. */
export function normalizeUrl(href: string): string {
  const url = new URL(href);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || key === "fbclid" || key === "gclid") url.searchParams.delete(key);
  }
  url.hostname = url.hostname.replace(/^www\./i, "");
  return url.href;
}

const firstLine = (error: unknown) => (error instanceof Error ? error.message.split("\n")[0]! : "failed");

function results(rows: { url?: unknown; title?: unknown; text?: unknown }[], limit = 8): Page[] {
  const seen = new Set<string>();
  const pages: Page[] = [];
  for (const row of rows) {
    const url = typeof row.url === "string" ? row.url : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (!URL.canParse(url) || !title) continue;
    let normalized: string;
    try {
      normalized = normalizeUrl(url);
    } catch {
      continue;
    }
    if (!/^https?:/i.test(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    pages.push({ title, url: normalized, text: typeof row.text === "string" ? row.text.trim() : "" });
    if (pages.length >= limit) break;
  }
  return pages;
}

/** SearXNG's JSON API; the instance must allow format=json in its settings. */
async function searxng(web: SafeFetch, base: string, query: string, signal: AbortSignal): Promise<Page[]> {
  const target = new URL(base);
  target.searchParams.set("q", query);
  target.searchParams.set("format", "json");
  const response = await web(target.href, { headers: { accept: "application/json", "user-agent": "Autonix" }, signal });
  if (!response.ok) throw new Error(`status ${response.status}`);
  const body = (await response.json()) as { results?: { url?: unknown; title?: unknown; content?: unknown }[] };
  return results((body.results ?? []).map((r) => ({ url: r.url, title: r.title, text: r.content })));
}

async function tavily(web: SafeFetch, key: string, query: string, signal: AbortSignal): Promise<Page[]> {
  const response = await web("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: 8 }),
    signal,
  });
  if (!response.ok) throw new Error(`status ${response.status}`);
  const body = (await response.json()) as { results?: { url?: unknown; title?: unknown; content?: unknown }[] };
  return results((body.results ?? []).map((r) => ({ url: r.url, title: r.title, text: r.content })));
}

let scraping = 0;
const waiting: (() => void)[] = [];

/** Scraping search engines is slow and easily blocked: two at a time, with a pause between runs. */
async function throttled<T>(work: () => Promise<T>): Promise<T> {
  if (scraping >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
  scraping++;
  try {
    return await work();
  } finally {
    await new Promise((resolve) => setTimeout(resolve, process.env.VITEST ? 50 : 1_000 + Math.random() * 1_000));
    scraping--;
    waiting.shift()?.();
  }
}

async function searchWith(config: Config, engine: Engine, query: string, signal: AbortSignal): Promise<Page[]> {
  const { browser } = await sharedBrowser(config);
  const context = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
  const stop = () => void context.close().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    const page = await context.newPage();
    await page.goto(engine.url.replace("{q}", encodeURIComponent(query)), { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForSelector(engine.item, { timeout: 8_000 });
    const [items, link, snippet] = [engine.item, engine.link, engine.snippet].map((s) => JSON.stringify(s));
    const raw = (await page.evaluate(`[...document.querySelectorAll(${items})].slice(0, 12).map((item) => {
      const a = item.querySelector(${link});
      return { href: a?.href || '', title: (a?.innerText || '').trim(), text: (item.querySelector(${snippet})?.innerText || '').trim() };
    })`)) as { href: string; title: string; text: string }[];
    return results(raw.map((r) => ({ url: unwrapLink(r.href) ?? "", title: r.title.split("\n").at(-1) ?? "", text: r.text })));
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

/** Asks each provider in turn until one answers. Page reads go through `web`, never around it. */
export async function search(ctx: { config: Config; web: SafeFetch }, query: string, signal: AbortSignal): Promise<Page[]> {
  const { config } = ctx;
  const problems: string[] = [];
  if (config.searxngUrl) {
    try {
      const found = await searxng(ctx.web, config.searxngUrl, query, signal);
      if (found.length) return found;
      problems.push("searxng: no results");
    } catch (error) {
      signal.throwIfAborted();
      problems.push(`searxng: ${firstLine(error)}`);
    }
  }
  if (config.tavilyApiKey) {
    try {
      const found = await tavily(ctx.web, config.tavilyApiKey, query, signal);
      if (found.length) return found;
      problems.push("tavily: no results");
    } catch (error) {
      signal.throwIfAborted();
      problems.push(`tavily: ${firstLine(error)}`);
    }
  }
  const engines = config.searchUrl ? [{ ...ENGINES[0]!, url: config.searchUrl }] : ENGINES;
  for (const engine of engines) {
    signal.throwIfAborted();
    try {
      const found = await throttled(() => searchWith(config, engine, query, signal));
      if (found.length) return found;
      problems.push(`${new URL(engine.url).hostname}: no results`);
    } catch (error) {
      signal.throwIfAborted();
      const message = (error as Error).message.split("\n")[0]!;
      if (message.startsWith("No browser")) throw error;
      // A time-out on the results usually means the engine showed a bot check instead.
      problems.push(`${new URL(engine.url).hostname}: ${/waitForSelector/.test(message) ? "no results (it may be blocking automated searches)" : message}`);
    }
  }
  throw new Error(`Search failed. ${problems.join("; ")}`);
}
