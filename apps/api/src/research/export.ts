/**
 * Markdown and PDF export of a finished research report.
 * The report is untrusted text: raw HTML is escaped before rendering, and the
 * PDF page runs without JavaScript and without network access.
 */
import { chromium } from "playwright-core";
import { marked } from "marked";
import type { Config } from "../config.js";
import type { RunDetail } from "./store.js";

export function exportFolder(config: Config, userId: string, runId: string): string {
  return `${config.dataDir}/research/${userId}/${runId}`;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const dateOf = (run: RunDetail) => (run.finishedAt ? new Date(run.finishedAt) : new Date(run.createdAt)).toISOString().slice(0, 10);

export function exportMarkdown(run: RunDetail): string {
  const title = run.title || run.question;
  return `# ${title}\n\n_${dateOf(run)}_\n\n${run.report ?? ""}\n`;
}

/** The report as a standalone HTML document: title, date, contents, page numbers. */
export function exportHtml(run: RunDetail): string {
  const title = run.title || run.question;
  // marked would pass raw HTML through; escaping "<" keeps every tag as text.
  const body = String(marked.parse((run.report ?? "").replace(/</g, "&lt;"), { async: false }));
  const toc: { id: string; text: string }[] = [];
  const withIds = body.replace(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/g, (_m, inner: string) => {
    const id = `sec-${toc.length + 1}`;
    toc.push({ id, text: inner.replace(/<[^>]+>/g, "") });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  const contents = toc.length
    ? `<nav class="toc"><h1>Contents</h1><ol>${toc.map((t) => `<li><a href="#${t.id}">${t.text}</a></li>`).join("")}</ol></nav>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; }
  body { font-family: Georgia, "Times New Roman", serif; font-size: 11pt; line-height: 1.55; color: #1a1a1a; margin: 0; }
  header { border-bottom: 1px solid #d0d0d0; margin-bottom: 22px; padding-bottom: 12px; }
  header h1 { font-size: 22pt; margin: 0 0 4px; line-height: 1.2; }
  header p { margin: 0; color: #666; font-size: 10pt; }
  .toc { border: 1px solid #e2e2e2; background: #fafafa; border-radius: 6px; padding: 12px 18px; margin-bottom: 24px; }
  .toc h1 { font-size: 11pt; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 8px; color: #555; }
  .toc ol { margin: 0; padding-left: 20px; }
  .toc a { color: #1a1a1a; text-decoration: none; }
  h2 { font-size: 15pt; margin: 26px 0 8px; page-break-after: avoid; }
  h3 { font-size: 12.5pt; margin: 18px 0 6px; page-break-after: avoid; }
  p { margin: 0 0 10px; }
  a { color: #1a4f8b; }
  ul, ol { padding-left: 22px; }
  li { margin-bottom: 4px; }
  blockquote { border-left: 3px solid #ccc; margin: 10px 0; padding: 2px 14px; color: #444; }
  code { font-family: Menlo, Consolas, monospace; font-size: 9.5pt; background: #f2f2f2; padding: 1px 4px; border-radius: 3px; }
  pre { background: #f6f6f6; padding: 10px 12px; border-radius: 5px; overflow: hidden; white-space: pre-wrap; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 10px 0; font-size: 10pt; }
  th, td { border: 1px solid #d5d5d5; padding: 5px 8px; text-align: left; vertical-align: top; }
</style>
</head>
<body>
<header><h1>${escapeHtml(title)}</h1><p>${dateOf(run)}</p></header>
${contents}
<main>${withIds}</main>
</body>
</html>`;
}

export async function exportPdf(config: Config, run: RunDetail): Promise<Buffer> {
  const html = exportHtml(run);
  // CloakBrowser is for searching; export uses plain Chromium so it works with search disabled.
  const choices = config.browserPath ? [{ executablePath: config.browserPath }] : [{}, { channel: "chrome" }, { channel: "msedge" }];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let lastError: unknown;
  for (const choice of choices) {
    for (const chromiumSandbox of [true, false]) {
      try {
        browser = await chromium.launch({ ...choice, chromiumSandbox });
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (browser) break;
  }
  if (!browser) throw lastError instanceof Error ? lastError : new Error("No browser could be started for PDF export.");
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    // No request leaves the page: images, fonts and links are all blocked.
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: "<div style=\"width:100%;text-align:center;font-size:8px;color:#777\"><span class=\"pageNumber\"></span> / <span class=\"totalPages\"></span></div>",
      margin: { top: "18mm", bottom: "18mm", left: "18mm", right: "18mm" },
    });
    await context.close();
    return Buffer.from(pdf);
  } finally {
    await browser.close().catch(() => {});
  }
}

export function exportFileName(run: RunDetail, extension: string): string {
  const base = (run.title || run.question).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "research";
  return `${base}.${extension}`;
}
