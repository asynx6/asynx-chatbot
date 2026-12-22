/** Web search and page reading. All page text is untrusted data. */
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

const MAX_PAGE_BYTES = 1_500_000;
const MAX_REDIRECTS = 4;

export interface Page { title: string; url: string; text: string }

export async function searchWeb(fetcher: SafeFetch, apiKey: string, query: string, signal: AbortSignal): Promise<Page[]> {
  const response = await fetcher("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, max_results: 5 }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!response.ok) throw new Error(`Search failed with status ${response.status}.`);
  const body = (await response.json()) as { results?: { title: string; url: string; content: string }[] };
  return (body.results ?? []).filter((r) => /^https?:\/\//i.test(r.url)).map((r) => ({ title: r.title || r.url, url: r.url, text: r.content }));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function readableText(html: string): { title: string; text: string } {
  const decode = (value: string) => value.replace(/&(#\d+|amp|lt|gt|quot|apos|nbsp);/g, (all, name: string) =>
    name[0] === "#" ? (Number(name.slice(1)) <= 0x10ffff ? String.fromCodePoint(Number(name.slice(1))) : all) : ENTITIES[name]!);
  const title = decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "").trim();
  const text = decode(html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|head|nav|footer)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/[ \t\r]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  return { title, text };
}

/** Fetches a public page. `fetcher` must refuse private addresses; every redirect hop goes through it again. */
export async function readPage(fetcher: SafeFetch, address: string, signal: AbortSignal): Promise<Page> {
  let url = address;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = URL.canParse(url) ? new URL(url) : null;
    if (!target || !["http:", "https:"].includes(target.protocol) || target.username || target.password) {
      throw new AppError(400, "blocked_address");
    }
    const response = await fetcher(target.href, { headers: { "user-agent": "AsynxChat", accept: "text/html,text/*,application/json" }, signal: limit });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, target).href;
      continue;
    }
    if (!response.ok) throw new Error(`The page is unavailable (status ${response.status}).`);
    const type = response.headers.get("content-type") ?? "";
    if (!/^(text\/|application\/(json|xml|xhtml))/i.test(type)) throw new Error(`Unsupported content type: ${type || "unknown"}.`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      chunks.push(chunk as Uint8Array);
      size += (chunk as Uint8Array).length;
      if (size >= MAX_PAGE_BYTES) break;
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const page = type.includes("html") ? readableText(raw) : { title: "", text: raw };
    return { title: page.title || target.hostname, url: target.href, text: page.text };
  }
  throw new Error("Too many redirects.");
}
