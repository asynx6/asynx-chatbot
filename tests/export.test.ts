/** Exporting a finished report as Markdown and PDF without any network access from the PDF. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Context } from "../apps/api/src/context.js";
import { createRun, finishRun } from "../apps/api/src/research/store.js";
import type { SafeFetch } from "../apps/api/src/ssrf.js";
import { client, testServer } from "./helpers.js";

const listen = (server: Server) => new Promise<string>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

let site: Server;
let siteUrl: string;
let server: Awaited<ReturnType<typeof testServer>>;
let leaked = 0;
let api: ReturnType<typeof client>;
let userId: string;
let ctx: Context;

beforeAll(async () => {
  site = createServer((_req, res) => {
    leaked++;
    res.setHeader("content-type", "image/png");
    res.end("not an image");
  });
  siteUrl = await listen(site);
  server = await testServer({
    TERMINAL_MODE: "host",
    ...(process.env.E2E_BROWSER_PATH && { BROWSER_PATH: process.env.E2E_BROWSER_PATH }),
  }, { web: (fetch as unknown as SafeFetch) });
  ctx = { config: server.config, db: server.db, fetcher: fetch as unknown as SafeFetch, web: fetch as unknown as SafeFetch, runs: new Map() };
  api = client(server.base);
  const before = new Set((await server.db.query<{ id: string }>("SELECT id FROM users")).map((u) => u.id));
  await api.session();
  userId = (await server.db.query<{ id: string }>("SELECT id FROM users")).find((u) => !before.has(u.id))!.id;
});

afterAll(async () => {
  await server.close();
  site.close();
});

describe("research export", () => {
  it("exports Markdown with title and date, and hides other users' runs", async () => {
    const run = await createRun(ctx, userId, { question: "cara export", mode: "quick" });
    await finishRun(ctx, run, "done", {
      title: "Laporan Export",
      report: "## Ringkasan\n\nIsi laporan [1].\n\n## Detail\n\nLebih banyak isi.",
    });
    const response = await api.request("GET", `/api/research/${run.id}/export?format=md`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(response.headers.get("content-disposition")).toContain(".md");
    const text = await response.text();
    expect(text.startsWith("# Laporan Export")).toBe(true);
    expect(text).toContain("## Ringkasan");
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}/);

    const other = client(server.base);
    await other.session();
    expect((await other.request("GET", `/api/research/${run.id}/export?format=md`)).status).toBe(404);
  });

  it("exports a PDF that starts with %PDF and never fetches anything from the report", async () => {
    const run = await createRun(ctx, userId, { question: "laporan dengan gambar", mode: "quick" });
    await finishRun(ctx, run, "done", {
      title: "Laporan Bergambar",
      report: `## Ringkasan\n\nTeks laporan dengan gambar.\n\n<img src="${siteUrl}/raw.png" alt="raw">\n\n![markdown](${siteUrl}/md.png)\n\n## Detail\n\nBagian kedua.`,
    });
    leaked = 0;
    const response = await api.request("GET", `/api/research/${run.id}/export?format=pdf`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain(".pdf");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    // Give a leaking page time to try; nothing is allowed out of the PDF renderer.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(leaked).toBe(0);
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    expect(text).toContain("Laporan Bergambar");
    expect(text).toContain("Ringkasan");
    expect(text).toContain("Detail");
    // Raw HTML stays visible text, never an element.
    expect(text).toContain("<img src=");
    expect(text).toMatch(/1 \/ \d/);
  });

  it("refuses to export a run that has no report yet", async () => {
    const run = await createRun(ctx, userId, { question: "masih jalan", mode: "quick" });
    const response = await api.request("GET", `/api/research/${run.id}/export?format=pdf`);
    expect(response.status).toBe(409);
  });
});
