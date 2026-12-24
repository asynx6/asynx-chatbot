/** Web page reading: HTML, text, JSON and PDF. All page text is untrusted data. */
import { extractText, getDocumentProxy } from "unpdf";
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

const MAX_PAGE_BYTES = 1_500_000;
const MAX_PDF_BYTES = 10_000_000;
const MAX_REDIRECTS = 4;

export interface Page { title: string; url: string; text: string; published?: string | null }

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

/** The publication date a page declares, as YYYY-MM-DD, if it declares one. */
export function publishedDate(html: string): string | null {
  const meta = /<meta[^>]+(?:property|name|itemprop)=["'](?:article:published_time|og:published_time|datePublished|pubdate|date)["'][^>]*>/i.exec(html)?.[0];
  const raw = (meta && /content=["']([^"']+)["']/i.exec(meta)?.[1]) ?? /"(?:datePublished|dateCreated)"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? "";
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

async function pdfText(bytes: Uint8Array): Promise<{ title: string; text: string }> {
  const doc = await getDocumentProxy(bytes);
  const { text } = await extractText(doc, { mergePages: true });
  const meta = (await doc.getMetadata().catch(() => null)) as { info?: { Title?: string } } | null;
  return { title: meta?.info?.Title?.trim() ?? "", text: Array.isArray(text) ? text.join("\n") : text };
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
    const response = await fetcher(target.href, { headers: { "user-agent": "Autonix", accept: "text/html,text/*,application/json,application/pdf" }, signal: limit });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, target).href;
      continue;
    }
    if (!response.ok) throw new Error(`The page is unavailable (status ${response.status}).`);
    const type = response.headers.get("content-type") ?? "";
    const pdf = /^application\/pdf\b/i.test(type);
    if (!pdf && !/^(text\/|application\/(json|xml|xhtml))/i.test(type)) throw new Error(`Unsupported content type: ${type || "unknown"}.`);
    const allowed = pdf ? MAX_PDF_BYTES : MAX_PAGE_BYTES;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      chunks.push(chunk as Uint8Array);
      size += (chunk as Uint8Array).length;
      if (size >= allowed) break;
    }
    if (pdf) {
      if (size >= MAX_PDF_BYTES) throw new Error("The PDF is too large.");
      const doc = await pdfText(Buffer.concat(chunks));
      return { title: doc.title || target.hostname, url: target.href, text: doc.text, published: null };
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const page = type.includes("html") ? readableText(raw) : { title: "", text: raw };
    return { title: page.title || target.hostname, url: target.href, text: page.text, published: type.includes("html") ? publishedDate(raw) : null };
  }
  throw new Error("Too many redirects.");
}
