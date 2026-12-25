/** Research runs, sources, claims and events. Every text field is encrypted at rest. */
import { randomUUID } from "node:crypto";
import type { Context } from "../context.js";
import { decryptSecret, encryptSecret } from "../crypto.js";

export type Mode = "quick" | "deep" | "max";
export type RunStatus = "running" | "done" | "failed" | "cancelled" | "interrupted";
export type AnswerStatus = "full" | "partial" | "none";

export interface SubQuestion { id: number; question: string; queries: string[]; sourceHints: string }
export interface Plan { title: string; subQuestions: SubQuestion[] }

export interface SourceSummary { id: number; title: string; url: string; domain: string; snippet: string }

export type ResearchEvent =
  | { type: "status"; message: string }
  | { type: "sources"; sources: SourceSummary[] }
  | { type: "text"; delta: string }
  | { type: "error"; message: string }
  | { type: "done"; status: RunStatus };

export type StoredEvent = ResearchEvent & { seq: number };

export interface Run {
  id: string;
  userId: string;
  question: string;
  title: string;
  mode: Mode;
  status: RunStatus;
  answerStatus: AnswerStatus | null;
  plan: Plan | null;
  report: string | null;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  finishedAt: string | null;
}
export interface RunSummary {
  id: string;
  question: string;
  title: string;
  mode: Mode;
  status: RunStatus;
  answerStatus: AnswerStatus | null;
  createdAt: string;
  finishedAt: string | null;
  sourceCount: number;
}
export interface Source {
  n: number;
  url: string;
  title: string;
  domain: string;
  quality: number | null;
  published: string | null;
  /** Left empty unless the caller asked for it: pages are long. */
  content: string;
}
export interface Claim {
  id: number;
  sourceN: number;
  subQuestion: number;
  /** The company, organisation, person or ticker the claim is about; claims without one are discarded. */
  entity?: string;
  claim: string;
  quote: string;
  importance: number;
  verified: boolean;
}
export interface RunDetail extends Run { sources: Source[]; claims: Claim[] }

/** The keys of a run: enough to encrypt and decrypt its rows. */
export interface RunRef { id: string; userId: string }

export interface RunPatch {
  status?: RunStatus;
  answerStatus?: AnswerStatus | null;
  plan?: Plan | null;
  report?: string | null;
  error?: string | null;
  title?: string;
  inputTokens?: number;
  outputTokens?: number;
  finished?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const aad = (userId: string, runId: string) => `research:${userId}:${runId}`;
const iso = (value: Date | string) => new Date(value).toISOString();
const seal = (ctx: Context, run: RunRef, value: string) => encryptSecret(ctx.config.masterKey, value, aad(run.userId, run.id));
const unseal = (ctx: Context, run: RunRef, value: string | null) =>
  value === null ? null : decryptSecret(ctx.config.masterKey, value, aad(run.userId, run.id));

interface RunRow {
  id: string; user_id: string; question: string; title: string; mode: Mode; status: RunStatus;
  answer_status: AnswerStatus | null; plan: string | null; report: string | null; error: string | null;
  input_tokens: number; output_tokens: number; created_at: Date | string; finished_at: Date | string | null;
}
interface SourceRow { n: number; url: string; title: string; domain: string; quality: number | null; published: string | null; content?: string }
interface ClaimRow { id: number | string; source_n: number; sub_question: number; entity: string; claim: string; quote: string; importance: number; verified: boolean }

function toRun(ctx: Context, row: RunRow): Run {
  const ref = { id: row.id, userId: row.user_id };
  const plan = unseal(ctx, ref, row.plan);
  return {
    id: row.id,
    userId: row.user_id,
    question: unseal(ctx, ref, row.question) ?? "",
    title: unseal(ctx, ref, row.title) ?? "",
    mode: row.mode,
    status: row.status,
    answerStatus: row.answer_status,
    plan: plan ? (JSON.parse(plan) as Plan) : null,
    report: unseal(ctx, ref, row.report),
    error: unseal(ctx, ref, row.error),
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    createdAt: iso(row.created_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
  };
}

export async function createRun(ctx: Context, userId: string, input: { question: string; mode: Mode }): Promise<Run> {
  const id = randomUUID();
  const ref = { id, userId };
  const [row] = await ctx.db.query<RunRow>(
    `INSERT INTO research_runs (id, user_id, question, title, mode, status) VALUES ($1, $2, $3, $4, $5, 'running') RETURNING *`,
    [id, userId, seal(ctx, ref, input.question), seal(ctx, ref, ""), input.mode]);
  return toRun(ctx, row!);
}

export async function getRun(ctx: Context, userId: string, id: string, options: { content?: boolean } = {}): Promise<RunDetail | null> {
  if (!UUID.test(id)) return null;
  const [row] = await ctx.db.query<RunRow>("SELECT * FROM research_runs WHERE id = $1 AND user_id = $2", [id, userId]);
  if (!row) return null;
  const run = toRun(ctx, row);
  const ref = { id: run.id, userId };
  const sourceRows = await ctx.db.query<SourceRow>(
    `SELECT n, url, title, domain, quality, published${options.content ? ", content" : ""} FROM research_sources WHERE run_id = $1 ORDER BY n`, [id]);
  const claimRows = await ctx.db.query<ClaimRow>("SELECT * FROM research_claims WHERE run_id = $1 ORDER BY id", [id]);
  const sources: Source[] = sourceRows.map((s) => ({
    n: s.n,
    url: s.url,
    title: unseal(ctx, ref, s.title) ?? "",
    domain: s.domain,
    quality: s.quality,
    published: s.published,
    content: options.content ? unseal(ctx, ref, s.content ?? "") ?? "" : "",
  }));
  const claims: Claim[] = claimRows.map((c) => ({
    id: Number(c.id),
    sourceN: c.source_n,
    subQuestion: c.sub_question,
    entity: c.entity ? unseal(ctx, ref, c.entity) ?? "" : "",
    claim: unseal(ctx, ref, c.claim) ?? "",
    quote: unseal(ctx, ref, c.quote) ?? "",
    importance: c.importance,
    verified: c.verified,
  }));
  return { ...run, sources, claims };
}

/** Searches question and title after decrypting them: the database never sees plain text. */
export async function listRuns(ctx: Context, userId: string, search?: string): Promise<RunSummary[]> {
  const rows = await ctx.db.query<RunRow & { source_count: number }>(
    `SELECT r.*, (SELECT count(*)::int FROM research_sources s WHERE s.run_id = r.id) AS source_count
     FROM research_runs r WHERE r.user_id = $1 ORDER BY r.created_at DESC`, [userId]);
  const needle = search?.trim().toLowerCase() ?? "";
  return rows
    .map((row) => {
      const run = toRun(ctx, row);
      return {
        id: run.id, question: run.question, title: run.title, mode: run.mode, status: run.status,
        answerStatus: run.answerStatus, createdAt: run.createdAt, finishedAt: run.finishedAt, sourceCount: row.source_count,
      };
    })
    .filter((run) => !needle || run.question.toLowerCase().includes(needle) || run.title.toLowerCase().includes(needle));
}

export async function deleteRun(ctx: Context, userId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await ctx.db.query<{ id: string }>("DELETE FROM research_runs WHERE id = $1 AND user_id = $2 RETURNING id", [id, userId]);
  return rows.length > 0;
}

/** Runs left in "running" by an earlier process can never finish. */
export async function interruptRunning(ctx: Context): Promise<void> {
  await ctx.db.query("UPDATE research_runs SET status = 'interrupted', finished_at = now() WHERE status = 'running'");
}

export async function addSource(ctx: Context, run: RunRef, source: Omit<Source, "quality" | "published"> & { quality?: number | null; published?: string | null }): Promise<void> {
  await ctx.db.query(
    `INSERT INTO research_sources (run_id, n, url, title, domain, quality, published, content) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (run_id, n) DO UPDATE SET url = EXCLUDED.url, title = EXCLUDED.title, domain = EXCLUDED.domain,
       quality = EXCLUDED.quality, published = EXCLUDED.published, content = EXCLUDED.content`,
    [run.id, source.n, source.url, seal(ctx, run, source.title), source.domain, source.quality ?? null, source.published ?? null, seal(ctx, run, source.content)]);
}

export async function addClaim(ctx: Context, run: RunRef, claim: { sourceN: number; subQuestion: number; entity?: string; claim: string; quote: string; importance: number; verified?: boolean }): Promise<number> {
  const [row] = await ctx.db.query<{ id: number | string }>(
    `INSERT INTO research_claims (run_id, source_n, sub_question, entity, claim, quote, importance, verified) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [run.id, claim.sourceN, claim.subQuestion, seal(ctx, run, claim.entity ?? ""), seal(ctx, run, claim.claim), seal(ctx, run, claim.quote), claim.importance, claim.verified ?? false]);
  return Number(row!.id);
}

/** A meaningful claim backed by a second, independent domain. */
export async function corroborateClaim(ctx: Context, run: RunRef, claimId: number): Promise<void> {
  await ctx.db.query("UPDATE research_claims SET verified = true WHERE id = $1 AND run_id = $2", [claimId, run.id]);
}

export async function appendEvent(ctx: Context, run: RunRef, event: ResearchEvent): Promise<number> {
  const [row] = await ctx.db.query<{ seq: number }>(
    `INSERT INTO research_events (run_id, seq, event)
     SELECT $1, COALESCE(MAX(seq), 0) + 1, $2 FROM research_events WHERE run_id = $1 RETURNING seq`,
    [run.id, seal(ctx, run, JSON.stringify(event))]);
  return row!.seq;
}

export async function listEvents(ctx: Context, userId: string, runId: string, after = 0): Promise<StoredEvent[]> {
  if (!UUID.test(runId)) return [];
  const rows = await ctx.db.query<{ seq: number; event: string }>(
    "SELECT seq, event FROM research_events WHERE run_id = $1 AND seq > $2 ORDER BY seq", [runId, after]);
  return rows.map((row) => ({
    ...(JSON.parse(decryptSecret(ctx.config.masterKey, row.event, aad(userId, runId))) as ResearchEvent),
    seq: row.seq,
  }));
}

export async function updateRun(ctx: Context, run: RunRef, patch: RunPatch): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [run.id, run.userId];
  const set = (column: string, value: unknown) => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  if (patch.status !== undefined) set("status", patch.status);
  if (patch.answerStatus !== undefined) set("answer_status", patch.answerStatus);
  if (patch.title !== undefined) set("title", seal(ctx, run, patch.title));
  if (patch.plan !== undefined) set("plan", patch.plan === null ? null : seal(ctx, run, JSON.stringify(patch.plan)));
  if (patch.report !== undefined) set("report", patch.report === null ? null : seal(ctx, run, patch.report));
  if (patch.error !== undefined) set("error", patch.error === null ? null : seal(ctx, run, patch.error));
  if (patch.inputTokens !== undefined) set("input_tokens", patch.inputTokens);
  if (patch.outputTokens !== undefined) set("output_tokens", patch.outputTokens);
  if (patch.finished) sets.push("finished_at = now()");
  if (!sets.length) return;
  await ctx.db.query(`UPDATE research_runs SET ${sets.join(", ")} WHERE id = $1 AND user_id = $2`, values);
}

export async function finishRun(ctx: Context, run: RunRef, status: RunStatus, patch: Omit<RunPatch, "status" | "finished"> = {}): Promise<void> {
  await updateRun(ctx, run, { ...patch, status, finished: true });
}
