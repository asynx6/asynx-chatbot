/** Web search without a search API: the server's browser reads a public search engine. */
import type { Config } from "../config.js";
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
    const seen = new Set<string>();
    return raw.flatMap((r) => {
      const url = unwrapLink(r.href);
      if (!url || !r.title || seen.has(url)) return [];
      seen.add(url);
      return [{ title: r.title.split("\n").at(-1)!, url, text: r.text }];
    }).slice(0, 8);
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

/** Asks each search engine in turn until one answers. */
export async function search(config: Config, query: string, signal: AbortSignal): Promise<Page[]> {
  const engines = config.searchUrl ? [{ ...ENGINES[0]!, url: config.searchUrl }] : ENGINES;
  const problems: string[] = [];
  for (const engine of engines) {
    signal.throwIfAborted();
    try {
      const results = await searchWith(config, engine, query, signal);
      if (results.length) return results;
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
