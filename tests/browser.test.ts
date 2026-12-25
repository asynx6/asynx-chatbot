/** The built-in browser: search, research and page testing, against local stand-in sites. */
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createGuard, startGuard } from "../apps/api/src/browser/guard.js";
import { webAddress } from "../apps/api/src/browser/page.js";
import type { SafeFetch } from "../apps/api/src/ssrf.js";
import { unwrapLink } from "../apps/api/src/browser/search.js";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

const listen = (server: Server) => new Promise<string>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

let site: Server;
let siteUrl: string;
let server: Awaited<ReturnType<typeof testServer>>;
let provider: FakeProvider;
const searched: string[] = [];

beforeAll(async () => {
  site = createServer((req, res) => {
    const url = new URL(req.url!, siteUrl);
    res.setHeader("content-type", "text/html");
    if (url.pathname === "/search") {
      const q = url.searchParams.get("q")!;
      searched.push(q);
      const id = encodeURIComponent(q);
      res.end(`<div class="result"><a class="result__a" href="${siteUrl}/article/${id}">About ${q}</a><p class="result__snippet">Snippet ${q}</p></div>`);
    } else res.end(`<title>Article</title><p>${"Facts about the topic. ".repeat(40)}</p>`);
  });
  siteUrl = await listen(site);
  server = await testServer({ TERMINAL_MODE: "host", BROWSER_ENGINE: "chromium", SEARCH_URL: `${siteUrl}/search?q={q}`,
    ...(process.env.E2E_BROWSER_PATH && { BROWSER_PATH: process.env.E2E_BROWSER_PATH }) },
    // Research downloads pages itself; in this test the pages are on this computer.
    { web: ((url: string) => fetch(url)) as unknown as SafeFetch });
  provider = await fakeProvider();
  provider.fallback.push({ match: /You assess whether a web source is trustworthy/, reply: textReply(JSON.stringify({ solid: false })) });
});
afterAll(async () => {
  await provider.close();
  await server.close();
  site.close();
});

const signIn = async () => {
  const api = client(server.base);
  await api.session();
  return api;
};
type Event = { type: string; message?: string; delta?: string; sources?: { url: string }[] };
const model = () => ({ provider: { name: "Test", baseUrl: provider.url, apiKey: "" }, model: "model-a" });

describe("helpers", () => {
  it("unwraps search engine redirect links", () => {
    expect(unwrapLink("https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa")).toBe("https://example.com/a");
    expect(unwrapLink(`https://www.bing.com/ck/a?u=a1${Buffer.from("https://example.com/b").toString("base64url")}`)).toBe("https://example.com/b");
    expect(unwrapLink("javascript:alert(1)")).toBeUndefined();
  });
  it("accepts only web addresses and workspace files", () => {
    expect(webAddress("example.com")).toBe("https://example.com");
    expect(webAddress("localhost:5173")).toBe("http://localhost:5173");
    expect(webAddress("workspace:app/index.html")).toBe("http://workspace.local/app/index.html");
    expect(() => webAddress("file:///etc/passwd")).toThrow();
  });
  it("keeps the server browser away from private addresses", async () => {
    const guard = createGuard();
    const address = new URL(await listen(guard));
    const status = await new Promise<number>((resolve) => {
      request({ host: address.hostname, port: address.port, path: `${siteUrl}/` }, (r) => { r.resume(); resolve(r.statusCode!); }).end();
    });
    const tunnel = await new Promise<number>((resolve) => {
      request({ host: address.hostname, port: address.port, method: "CONNECT", path: "169.254.169.254:443" })
        .on("connect", (r, socket) => { socket.destroy(); resolve(r.statusCode!); }).end();
    });
    guard.close();
    expect([status, tunnel]).toEqual([403, 403]);
  });

  it("allows only this computer besides public addresses in local mode", async () => {
    const guard = createGuard({ loopback: true });
    const address = new URL(await listen(guard));
    const get = (path: string) => new Promise<number>((resolve) => {
      request({ host: address.hostname, port: address.port, path }, (r) => { r.resume(); resolve(r.statusCode!); }).end();
    });
    const tunnel = (path: string) => new Promise<number>((resolve) => {
      request({ host: address.hostname, port: address.port, method: "CONNECT", path })
        .on("connect", (r, socket) => { socket.destroy(); resolve(r.statusCode!); }).end();
    });
    const port = new URL(siteUrl).port;
    const statuses = [await get(`${siteUrl}/`), await get(`http://localhost:${port}/`), await tunnel(`127.0.0.1:${port}`),
      await get("http://192.168.1.1/"), await tunnel("10.0.0.1:443"), await tunnel("169.254.169.254:80")];
    guard.close();
    expect(statuses).toEqual([200, 200, 200, 403, 403, 403]);
  });

  it("caches one guard per loopback setting and keeps the strict one blocking localhost", async () => {
    const open = new URL(await startGuard(true));
    const strict = new URL(await startGuard(false));
    expect(open.port).not.toBe(strict.port);
    expect(new URL(await startGuard(false)).port).toBe(strict.port);
    const status = await new Promise<number>((resolve) => {
      request({ host: strict.hostname, port: strict.port, path: `${siteUrl}/` }, (r) => { r.resume(); resolve(r.statusCode!); }).end();
    });
    expect(status).toBe(403);
  });
});

afterEach(() => { provider.routes.length = 0; });

describe("research", () => {
  it("searches with the browser, reads pages and writes a report", async () => {
    const api = await signIn();
    provider.routes.push(
      { match: /You lead a research team/, reply: textReply(JSON.stringify({ title: "Topic", subQuestions: [{ question: "topic", queries: ["alpha"], sourceHints: "" }] })) },
      { match: /You extract evidence/, reply: textReply(JSON.stringify({ claims: [{ entity: "Topic", quote: "Facts about the topic.", claim: "Facts are stated about the topic.", importance: 3 }] })) },
      { match: /You check a researcher's evidence/, reply: textReply(JSON.stringify({ enough: true, queries: [], gaps: [] })) },
      { match: /You plan the sections/, reply: textReply(JSON.stringify({ headings: { summary: "Summary", answer: "Answer", comparison: "Comparison", disagreement: "Disagreement", uncertainty: "Uncertainty", next: "Next steps", sources: "Sources" }, sections: [{ subQuestion: 1, heading: "Topic" }] })) },
      { match: /You write one section/, reply: textReply("Report [1].") },
      { match: /You check report paragraphs/, reply: textReply(JSON.stringify({ checks: [{ index: 0, verdict: "supported" }, { index: 1, verdict: "supported" }] })) },
    );
    searched.length = 0;
    const { id } = await api.json<{ id: string }>("POST", "/api/research", { query: "topic", ...model() });
    const events = await readEvents<Event>(await api.request("GET", `/api/research/${id}/events`));
    expect(searched).toEqual(["alpha"]);
    expect(events.filter((e) => e.type === "sources").at(-1)!.sources).toHaveLength(1);
    expect(events.filter((e) => e.type === "text").map((e) => e.delta).join("")).toContain("Report [1].");
    expect(events.at(-1)!.type).toBe("done");
    expect(JSON.stringify(provider.requests.at(-1)!.body)).toContain("Facts about the topic.");
  }, 60_000);
});

describe("browser tools", () => {
  it("opens a workspace page, fills a form, reports errors and saves a screenshot", async () => {
    const api = await signIn();
    const html = `<title>App</title><input aria-label="Name"><button onclick="document.querySelector('p').textContent='Hello '+document.querySelector('input').value;console.error('boom')">Greet</button><p></p>`;
    provider.requests.length = 0;
    provider.replies.push(
      toolReply("write_file", { path: "index.html", content: html }),
      toolReply("browser_open", { url: "workspace:index.html" }),
      toolReply("browser_type", { ref: "1", text: "Ana", submit: "no" }),
      toolReply("browser_click", { ref: "2" }),
      toolReply("browser_screenshot", { path: "shots/app.png" }),
      textReply("Done."),
    );
    await readEvents(await api.request("POST", "/api/runs", {
      provider: { name: "Test", baseUrl: provider.url, apiKey: "" }, model: "model-a", system: "", temperature: 0, maxTokens: 500, stream: true,
      messages: [{ role: "user", content: "Test the app." }], capabilities: ["files", "code"],
      permissions: { fileRead: "allow", fileWrite: "allow", network: "allow", terminal: "allow" },
    }));
    const results = (provider.requests.at(-1)!.body.messages as { role: string; content: string }[]).filter((m) => m.role === "tool").map((m) => m.content);
    expect(results[1]).toContain('[2] button "Greet"');
    expect(results[3]).toContain("Hello Ana");
    expect(results[3]).toContain("console: boom");
    expect(results[4]).toContain("Saved a screenshot");
  }, 90_000);
});
