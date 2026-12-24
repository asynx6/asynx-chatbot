/** Orchestrates a research run: plan, parallel researchers, then a report written from the claims. */
import { search } from "../browser/search.js";
import type { Context } from "../context.js";
import { AppError } from "../errors.js";
import { describe } from "../errors-text.js";
import type { Page } from "../web.js";
import { createRunContext, type Model } from "./model.js";
import { makePlan } from "./plan.js";
import { investigate, type Candidate, type Evidence } from "./researcher.js";
import { writeReport, type WriterSource } from "./writer.js";
import {
  addClaim as storeClaim, addSource, corroborateClaim, updateRun,
  type AnswerStatus, type Claim, type Plan, type ResearchEvent, type Run, type SourceSummary,
} from "./store.js";

export interface ResearchResult {
  report: string;
  answerStatus: AnswerStatus;
  title: string;
  plan: Plan;
  inputTokens: number;
  outputTokens: number;
}

/** The pages, claims and searches shared by every researcher of one run. */
class Ledger implements Evidence {
  private urls = new Map<string, number>();
  private pages: { n: number; domain: string; text: string }[] = [];
  private rows: WriterSource[] = [];
  private claims = new Set<string>();
  private queries = new Map<string, Promise<Page[]>>();

  constructor(private run: ReturnType<typeof createRunContext>) {}

  search(query: string, signal: AbortSignal): Promise<Page[]> {
    const key = query.trim().toLowerCase();
    let pending = this.queries.get(key);
    if (!pending) {
      const request = search(this.run.ctx, query, signal);
      pending = request;
      this.queries.set(key, request);
      request.catch(() => { if (this.queries.get(key) === request) this.queries.delete(key); });
    }
    return pending;
  }

  known(url: string): boolean { return this.urls.has(url); }
  remaining(): number { return Math.max(0, this.run.budget.maxSources - this.urls.size); }
  count(): number { return this.urls.size; }
  list(): SourceSummary[] { return this.rows.map((r) => ({ id: r.n, title: r.title, url: r.url, domain: r.domain, snippet: this.pages.find((p) => p.n === r.n)?.text.slice(0, 300) ?? "" })); }
  entries(): WriterSource[] { return [...this.rows]; }
  sources(): { n: number; domain: string; text: string }[] { return this.pages; }

  async add(page: Candidate & { domain: string }): Promise<number | null> {
    const existing = this.urls.get(page.url);
    if (existing !== undefined) return existing;
    if (this.urls.size >= this.run.budget.maxSources) return null;
    const n = this.urls.size + 1;
    this.urls.set(page.url, n);
    await addSource(this.run.ctx, this.run.ref, {
      n, url: page.url, title: page.title, domain: page.domain, quality: page.quality,
      published: page.published ?? null, content: page.text,
    });
    this.rows.push({ n, title: page.title, url: page.url, domain: page.domain, quality: page.quality, published: page.published ?? null });
    this.pages.push({ n, domain: page.domain, text: page.text });
    this.run.emit({ type: "sources", sources: this.list() });
    return n;
  }

  async addClaim(draft: { sourceN: number; subQuestion: number; claim: string; quote: string; importance: number }): Promise<Claim | null> {
    const key = draft.claim.toLowerCase().replace(/\s+/g, " ");
    if (this.claims.has(key)) return null;
    this.claims.add(key);
    const id = await storeClaim(this.run.ctx, this.run.ref, draft);
    return { id, ...draft, verified: false };
  }

  async corroborate(claimId: number): Promise<void> {
    await corroborateClaim(this.run.ctx, this.run.ref, claimId);
  }
}

function sourcesMarkdown(question: string, sources: SourceSummary[]): string {
  if (!sources.length) return `No sources were found for: ${question}`;
  return `## Sources for ${question}\n\n${sources.map((s) => `- **${s.title}** [${s.id}] — ${s.url}\n  ${s.snippet.replace(/\s+/g, " ").slice(0, 240)}`).join("\n")}\n\n*Connect a model in Settings > Models to get a written report.*`;
}

export async function runResearch(ctx: Context, run: Run, model: Model | undefined,
  emit: (event: ResearchEvent) => void, signal: AbortSignal): Promise<ResearchResult> {
  const rc = createRunContext(ctx, run, model, signal, emit);
  const ledger = new Ledger(rc);
  const done = (report: string, answerStatus: AnswerStatus, plan: Plan): ResearchResult =>
    ({ report, answerStatus, title: plan.title, plan, inputTokens: rc.used.input, outputTokens: rc.used.output });

  let plan: Plan;
  if (model) {
    emit({ type: "status", message: "Planning the research" });
    plan = await makePlan(rc);
    await updateRun(ctx, run, { title: plan.title, plan });
    emit({ type: "status", message: `Plan: ${plan.subQuestions.length} sub-questions` });
  } else {
    // Without a model there is nothing to plan with: one sub-question and the question as the query.
    plan = { title: run.question.slice(0, 140), subQuestions: [{ id: 1, question: run.question, queries: [run.question], sourceHints: "" }] };
    await updateRun(ctx, run, { plan });
  }

  const gaps: string[] = [];
  const claims: Claim[] = [];
  let failed = false;
  if (!model) {
    emit({ type: "status", message: "Searching the web" });
    await investigate(rc, plan.subQuestions[0]!, ledger);
    signal.throwIfAborted();
    return done(sourcesMarkdown(run.question, ledger.list()), ledger.count() ? "partial" : "none", plan);
  }

  const queue = [...plan.subQuestions];
  const worker = async () => {
    for (let sub = queue.shift(); sub; sub = queue.shift()) {
      signal.throwIfAborted();
      emit({ type: "status", message: `Researcher ${sub.id} started: ${sub.question.slice(0, 100)}` });
      try {
        const finding = await investigate(rc, sub, ledger);
        claims.push(...finding.claims);
        gaps.push(...finding.gaps);
        emit({ type: "status", message: `Researcher ${sub.id} finished: ${finding.claims.length} claims` });
      } catch (error) {
        if (signal.aborted) throw error;
        failed = true;
        const message = error instanceof AppError ? describe(error.code, "Model") : (error instanceof Error ? error.message.split("\n")[0] : "failed");
        gaps.push(`Part "${sub.question.slice(0, 100)}" could not be researched: ${message}`);
        emit({ type: "status", message: `Researcher ${sub.id} failed: ${message}` });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  signal.throwIfAborted();

  // The writer only sees the ledger, never the open web.
  emit({ type: "status", message: "Writing the report" });
  const written = await writeReport(rc, {
    plan, claims, gaps, sources: ledger.entries(), blocked: failed || !rc.canSpend(),
  }, (delta) => emit({ type: "text", delta }));
  return done(written.report, written.answerStatus, plan);
}
