/** Research: encrypted storage, background jobs, event replay, cancel and delete. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Context } from "../apps/api/src/context.js";
import { isActive } from "../apps/api/src/research/jobs.js";
import {
  addClaim, addSource, appendEvent, createRun, deleteRun, finishRun, getRun, interruptRunning, listRuns,
} from "../apps/api/src/research/store.js";
import type { SafeFetch } from "../apps/api/src/ssrf.js";
import { client, fakeProvider, hangingReply, readEvents, testServer, textReply, type FakeProvider } from "./helpers.js";

const listen = (server: Server) => new Promise<string>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

let site: Server;
let siteUrl: string;
let server: Awaited<ReturnType<typeof testServer>>;
let provider: FakeProvider;
let ctx: Context;
let apiA: ReturnType<typeof client>;
let apiB: ReturnType<typeof client>;
let userA: string;
let userB: string;

beforeAll(async () => {
  site = createServer((req, res) => {
    const url = new URL(req.url!, siteUrl);
    res.setHeader("content-type", "text/html");
    if (url.pathname === "/search") {
      const q = url.searchParams.get("q")!;
      res.end(`<div class="result"><a class="result__a" href="${siteUrl}/article/${encodeURIComponent(q)}">About ${q}</a><p class="result__snippet">Snippet ${q}</p></div>`);
    } else res.end(`<title>Article</title><p>${"Facts about the topic. ".repeat(40)}</p>`);
  });
  siteUrl = await listen(site);
  server = await testServer({
    TERMINAL_MODE: "host",
    BROWSER_ENGINE: "chromium",
    SEARCH_URL: `${siteUrl}/search?q={q}`,
    ...(process.env.E2E_BROWSER_PATH && { BROWSER_PATH: process.env.E2E_BROWSER_PATH }),
  }, { web: ((url: string) => fetch(url)) as unknown as SafeFetch });
  provider = await fakeProvider();
  ctx = { config: server.config, db: server.db, fetcher: fetch as unknown as SafeFetch, web: fetch as unknown as SafeFetch, runs: new Map() };
  apiA = client(server.base);
  apiB = client(server.base);
  await apiA.session();
  userA = (await server.db.query<{ id: string }>("SELECT id FROM users"))[0]!.id;
  await apiB.session();
  userB = (await server.db.query<{ id: string }>("SELECT id FROM users")).find((u) => u.id !== userA)!.id;
});

afterAll(async () => {
  await provider.close();
  await server.close();
  site.close();
});

type Event = { type: string; seq?: number; message?: string; delta?: string; status?: string; sources?: { url: string }[] };
type RunShape = { id: string; status: string; report: string | null; error: string | null; answerStatus: string | null; sources: { url: string; n: number }[] };
const model = () => ({ provider: { name: "Test", baseUrl: provider.url, apiKey: "" }, model: "model-a" });

async function waitFor<T>(check: () => Promise<T | undefined | false>, timeoutMs = 30_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for the research run");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe("research store", () => {
  it("keeps a run private to its owner and removes its children with it", async () => {
    const run = await createRun(ctx, userA, { question: "ZZQUESTIONZZ", mode: "quick" });
    await addSource(ctx, run, { n: 1, url: "https://example.com/a", title: "ZZTITLEZZ", domain: "example.com", content: "ZZCONTENTZZ" });
    await addClaim(ctx, run, { sourceN: 1, subQuestion: 0, claim: "ZZCLAIMZZ", quote: "ZZCONTENTZZ", importance: 4 });
    expect(await appendEvent(ctx, run, { type: "status", message: "ZZEVENTZZ" })).toBe(1);
    await finishRun(ctx, run, "done", { report: "ZZREPORTZZ", title: "ZZTITLEZZ" });

    // Someone else's run does not exist for user B.
    expect(await getRun(ctx, userB, run.id)).toBeNull();
    expect(await deleteRun(ctx, userB, run.id)).toBe(false);
    expect(await listRuns(ctx, userB)).toEqual([]);

    const mine = await getRun(ctx, userA, run.id, { content: true });
    expect(mine).toMatchObject({ question: "ZZQUESTIONZZ", title: "ZZTITLEZZ", report: "ZZREPORTZZ", status: "done" });
    expect(mine!.sources[0]).toMatchObject({ n: 1, content: "ZZCONTENTZZ", title: "ZZTITLEZZ" });
    expect(mine!.claims[0]).toMatchObject({ claim: "ZZCLAIMZZ", quote: "ZZCONTENTZZ", importance: 4 });

    // The database only holds ciphertext.
    const [row] = await server.db.query<{ question: string; title: string; report: string; plan: string | null }>(
      "SELECT question, title, report, plan FROM research_runs WHERE id = $1", [run.id]);
    for (const value of [row!.question, row!.title, row!.report]) expect(value).not.toContain("ZZ");
    const [source] = await server.db.query<{ title: string; content: string }>("SELECT title, content FROM research_sources WHERE run_id = $1", [run.id]);
    expect(JSON.stringify(source)).not.toContain("ZZ");
    const [claim] = await server.db.query<{ claim: string; quote: string }>("SELECT claim, quote FROM research_claims WHERE run_id = $1", [run.id]);
    expect(JSON.stringify(claim)).not.toContain("ZZ");
    const [event] = await server.db.query<{ event: string }>("SELECT event FROM research_events WHERE run_id = $1", [run.id]);
    expect(event!.event).not.toContain("ZZ");

    // Search happens after decrypting.
    expect(await listRuns(ctx, userA, "questionz")).toHaveLength(1);
    expect(await listRuns(ctx, userA, "not in the run")).toEqual([]);

    expect(await deleteRun(ctx, userA, run.id)).toBe(true);
    expect(await getRun(ctx, userA, run.id)).toBeNull();
    for (const table of ["research_sources", "research_claims", "research_events"]) {
      expect(await server.db.query(`SELECT 1 FROM ${table} WHERE run_id = $1`, [run.id])).toEqual([]);
    }
  });

  it("marks runs left running by a restart as interrupted", async () => {
    const run = await createRun(ctx, userA, { question: "left behind", mode: "quick" });
    expect(run.status).toBe("running");
    await interruptRunning(ctx);
    const row = await getRun(ctx, userA, run.id);
    expect(row).toMatchObject({ status: "interrupted" });
    expect(row!.finishedAt).not.toBeNull();
    await deleteRun(ctx, userA, run.id);
  });
});

describe("research jobs", () => {
  it("finishes in the background and replays stored events without repeats", async () => {
    provider.replies.push(textReply("alpha query"), textReply("DONE"), textReply("Report [1]."));
    const { id } = await apiA.json<{ id: string }>("POST", "/api/research", { query: "topic", ...model() });

    // Nobody is listening to the stream: the run still finishes and keeps its report and sources.
    const run = await waitFor(async () => {
      const r = await apiA.json<RunShape>("GET", `/api/research/${id}`);
      return r.status === "done" ? r : undefined;
    });
    expect(run.report).toBe("Report [1].");
    expect(run.answerStatus).toBe("full");
    expect(run.sources).toHaveLength(1);
    expect(run.sources[0]!.url).toContain("/article/");

    const all = await readEvents<Event>(await apiA.request("GET", `/api/research/${id}/events?after=0`));
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i + 1));
    expect(all.at(-1)).toMatchObject({ type: "done", status: "done" });
    const lastText = all.filter((e) => e.type === "text").at(-1)!;
    const tail = await readEvents<Event>(await apiA.request("GET", `/api/research/${id}/events?after=${lastText.seq}`));
    expect(tail.map((e) => e.seq)).toEqual([lastText.seq! + 1]);
    expect(tail[0]).toMatchObject({ type: "done", status: "done" });

    // Another user cannot see the run or its stream.
    expect((await apiB.request("GET", `/api/research/${id}`)).status).toBe(404);
    expect((await apiB.request("GET", `/api/research/${id}/events`)).status).toBe(404);
    expect((await apiB.request("DELETE", `/api/research/${id}`)).status).toBe(404);
    expect(await apiB.json<{ runs: unknown[] }>("GET", "/api/research")).toEqual({ runs: [] });

    // It shows up in the history, and searching filters it.
    expect(await apiA.json<{ runs: { id: string }[] }>("GET", "/api/research?q=topic")).toMatchObject({ runs: [{ id }] });
    expect(await apiA.json<{ runs: unknown[] }>("GET", "/api/research?q=nothing-like-this")).toEqual({ runs: [] });
  }, 60_000);

  it("keeps going when the viewer disconnects", async () => {
    provider.replies.push(textReply("disconnect query"), textReply("DONE"), textReply("Still here [1]."));
    const { id } = await apiA.json<{ id: string }>("POST", "/api/research", { query: "disconnect", ...model() });
    const stream = await apiA.request("GET", `/api/research/${id}/events?after=0`);
    const reader = stream.body!.getReader();
    await reader.read();
    await reader.cancel();
    const run = await waitFor(async () => {
      const r = await apiA.json<RunShape>("GET", `/api/research/${id}`);
      return r.status === "done" ? r : undefined;
    });
    expect(run.report).toBe("Still here [1].");
  }, 60_000);

  it("allows two active runs per user and cancels on request", async () => {
    provider.replies.push(hangingReply, hangingReply);
    const first = await apiA.json<{ id: string }>("POST", "/api/research", { query: "slow one", ...model() });
    const second = await apiA.json<{ id: string }>("POST", "/api/research", { query: "slow two", ...model() });
    expect((await apiA.request("POST", "/api/research", { query: "slow three", ...model() })).status).toBe(429);

    expect((await apiA.request("POST", `/api/research/${first.id}/cancel`, {})).status).toBe(200);
    await waitFor(async () => (await apiA.json<RunShape>("GET", `/api/research/${first.id}`)).status === "cancelled");
    expect(isActive(first.id)).toBe(false);
    await apiA.json("POST", `/api/research/${second.id}/cancel`, {});
    await waitFor(async () => (await apiA.json<RunShape>("GET", `/api/research/${second.id}`)).status === "cancelled");
    // Cancelled runs stay in the history with their final state.
    const { runs } = await apiA.json<{ runs: { id: string; status: string }[] }>("GET", "/api/research");
    expect(runs.find((r) => r.id === first.id)?.status).toBe("cancelled");
  }, 60_000);

  it("deleting a running research stops the job", async () => {
    provider.replies.push(hangingReply);
    const { id } = await apiA.json<{ id: string }>("POST", "/api/research", { query: "delete me", ...model() });
    expect(isActive(id)).toBe(true);
    expect((await apiA.request("DELETE", `/api/research/${id}`)).status).toBe(200);
    expect(isActive(id)).toBe(false);
    expect((await apiA.request("GET", `/api/research/${id}`)).status).toBe(404);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await server.db.query("SELECT 1 FROM research_events WHERE run_id = $1", [id])).toEqual([]);
  }, 30_000);
});
