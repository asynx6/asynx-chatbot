#!/usr/bin/env node
/**
 * Manual research evaluation. Not part of CI.
 *
 * Runs every question in questions.json against a running Autonix server,
 * records sources, domains, verified citations, tokens, duration and the
 * grades from a judge model, then prints a summary per mode.
 *
 * Required environment:
 *   EVAL_BASE_URL, EVAL_API_KEY, EVAL_MODEL   provider used by research
 * Optional:
 *   AUTONIX_URL          server (default http://localhost:3000)
 *   EVAL_PROVIDER_NAME   provider label (default "Eval")
 *   EVAL_JUDGE_MODEL     judge model (default EVAL_MODEL)
 *   EVAL_JUDGE_BASE_URL / EVAL_JUDGE_API_KEY  separate judge endpoint
 *   EVAL_MODES           comma separated modes (default "quick")
 *   EVAL_LABEL           name for the result file (default "current")
 *   EVAL_OUT             result JSON path (default tests/eval/results-<label>.json)
 *   EVAL_TIMEOUT_MS      per-run timeout (default 600000)
 *   EVAL_IDS             comma separated question ids to run a subset
 *
 * Baseline (old single-loop research at commit a48c76c) streams SSE straight
 * from POST /api/research, so pass --baseline (or EVAL_BASELINE=1): that path
 * has no stored claims or token counts and reports them as null.
 */
import { execSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const prefix = `--${name}=`;
  const found = args.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
};

const env = process.env;
const base = env.AUTONIX_URL || "http://localhost:3000";
const apiKey = env.EVAL_API_KEY || "";
const model = env.EVAL_MODEL || "";
if (!env.EVAL_BASE_URL || !apiKey || !model) {
  console.error("Set EVAL_BASE_URL, EVAL_API_KEY and EVAL_MODEL (provider used by research). See tests/eval/README notes in the main README.");
  process.exit(2);
}
const cfg = {
  provider: { name: env.EVAL_PROVIDER_NAME || "Eval", baseUrl: env.EVAL_BASE_URL, apiKey },
  model,
  judge: {
    baseUrl: env.EVAL_JUDGE_BASE_URL || env.EVAL_BASE_URL,
    apiKey: env.EVAL_JUDGE_API_KEY || apiKey,
    model: env.EVAL_JUDGE_MODEL || model,
  },
  modes: opt("modes", env.EVAL_MODES || "quick").split(",").map((m) => m.trim()).filter(Boolean),
  label: opt("label", env.EVAL_LABEL || "current"),
  baseline: flag("baseline") || env.EVAL_BASELINE === "1",
  timeoutMs: Number(env.EVAL_TIMEOUT_MS) || 600_000,
  ids: (env.EVAL_IDS || "").split(",").map((s) => s.trim()).filter(Boolean),
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (v, digits = 1) => (v === null || v === undefined ? null : Math.round(v * 10 ** digits) / 10 ** digits);
const avg = (values) => {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

async function signIn() {
  const response = await fetch(`${base}/api/session`, { method: "POST", headers: { "x-requested-with": "asynxchat" } });
  if (!response.ok) throw new Error(`POST /api/session -> ${response.status}`);
  const cookie = (response.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie) throw new Error("No session cookie returned");
  return cookie;
}

async function startRun(cookie, q, mode) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(`${base}/api/research`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "asynxchat", cookie },
      body: JSON.stringify({ query: q.question, mode, provider: cfg.provider, model: cfg.model }),
    });
    if (response.status === 429) {
      await sleep(30_000);
      continue;
    }
    if (!response.ok) throw new Error(`POST /api/research -> ${response.status} ${(await response.text()).slice(0, 300)}`);
    return response;
  }
  throw new Error("POST /api/research kept returning 429 (raise RESEARCH_RATE_LIMIT on the evaluation server)");
}

/** Current server: create a run, wait for it to finish, read the stored result. */
async function runCurrent(cookie, q, mode) {
  const started = Date.now();
  const response = await startRun(cookie, q, mode);
  const { id } = await response.json();
  if (!id) throw new Error("POST /api/research did not return an id");
  let run;
  while (Date.now() - started < cfg.timeoutMs) {
    const res = await fetch(`${base}/api/research/${id}`, { headers: { "x-requested-with": "asynxchat", cookie } });
    if (!res.ok) throw new Error(`GET /api/research/${id} -> ${res.status}`);
    run = await res.json();
    if (run.status !== "running") break;
    await sleep(2500);
  }
  if (!run || run.status === "running") throw new Error(`Run ${id} timed out after ${cfg.timeoutMs} ms`);
  const durationMs = run.finishedAt && run.createdAt ? new Date(run.finishedAt) - new Date(run.createdAt) : Date.now() - started;
  const claims = Array.isArray(run.claims) ? run.claims : [];
  const verified = claims.filter((c) => c.verified).length;
  const sources = Array.isArray(run.sources) ? run.sources : [];
  return {
    runId: id,
    status: run.status,
    answerStatus: run.answerStatus ?? null,
    report: run.report || "",
    sources: sources.length,
    domains: new Set(sources.map((s) => s.domain).filter(Boolean)).size,
    claims: claims.length,
    verifiedClaims: verified,
    verifiedPct: claims.length ? round((verified / claims.length) * 100) : null,
    inputTokens: run.inputTokens ?? null,
    outputTokens: run.outputTokens ?? null,
    totalTokens: (run.inputTokens ?? 0) + (run.outputTokens ?? 0) || null,
    durationMs,
    error: run.error || null,
  };
}

/** Baseline at a48c76c: POST /api/research streams the events; nothing is stored. */
async function runBaseline(cookie, q, mode) {
  const started = Date.now();
  const response = await startRun(cookie, q, mode);
  const type = response.headers.get("content-type") || "";
  if (!type.includes("event-stream")) throw new Error(`Expected an event stream from the baseline server, got ${type}`);
  const decoder = new TextDecoder();
  let buffer = "";
  let report = "";
  let sources = [];
  let error = null;
  let done = false;
  const handle = (line) => {
    if (!line.startsWith("data:")) return;
    let event;
    try {
      event = JSON.parse(line.slice(5).trim());
    } catch {
      return;
    }
    if (event.type === "sources" && Array.isArray(event.sources) && event.sources.length) sources = event.sources;
    if (event.type === "text" && typeof event.delta === "string") report += event.delta;
    if (event.type === "error") error = event.message || "error";
    if (event.type === "done") done = true;
  };
  const reader = response.body.getReader();
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) handle(line.replace(/\r$/, ""));
    if (Date.now() - started > cfg.timeoutMs) {
      await reader.cancel().catch(() => {});
      throw new Error(`Baseline run timed out after ${cfg.timeoutMs} ms`);
    }
  }
  if (buffer) handle(buffer.replace(/\r$/, ""));
  return {
    runId: null,
    status: error ? "failed" : done ? "done" : "ended",
    answerStatus: null,
    report,
    sources: sources.length,
    domains: new Set(sources.map((s) => s.domain || (s.url ? new URL(s.url).hostname : "")).filter(Boolean)).size,
    claims: null,
    verifiedClaims: null,
    verifiedPct: null,
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    durationMs: Date.now() - started,
    error,
  };
}

async function grade(q, report) {
  const prompt = [
    "You are grading a research report. Return ONLY a JSON object with three integers from 1 to 5:",
    "accuracy (is the answer factually right and faithful to its sources),",
    "completeness (does it cover what the question asks),",
    "sources (quality and independence of the sources and citations).",
    "If the question has no real answer, a report that says so clearly scores high on accuracy and completeness.",
    `Question: ${q.question}`,
    `Report:\n${(report || "(empty)").slice(0, 12_000)}`,
  ].join("\n\n");
  const response = await fetch(`${cfg.judge.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.judge.apiKey}` },
    body: JSON.stringify({ model: cfg.judge.model, messages: [{ role: "user", content: prompt }], temperature: 0 }),
  });
  if (!response.ok) throw new Error(`judge -> ${response.status}`);
  const data = await response.json();
  const text = data.choices?.[0]?.message?.content ?? "";
  const match = /\{[\s\S]*\}/.exec(String(text));
  if (!match) throw new Error("judge did not return JSON");
  const parsed = JSON.parse(match[0]);
  const clamp = (v) => Math.max(1, Math.min(5, Number(v)));
  return { accuracy: clamp(parsed.accuracy), completeness: clamp(parsed.completeness), sources: clamp(parsed.sources) };
}

const table = (rows, headers) => [
  `| ${headers.join(" | ")} |`,
  `| ${headers.map(() => "---").join(" | ")} |`,
  ...rows.map((r) => `| ${r.join(" | ")} |`),
].join("\n");

async function main() {
  const questions = JSON.parse(await readFile(path.join(ROOT, "tests/eval/questions.json"), "utf8"))
    .filter((q) => !cfg.ids.length || cfg.ids.includes(q.id));
  const cookie = await signIn();
  let commit = "unknown";
  try {
    commit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim() + (execSync("git status --porcelain", { cwd: ROOT }).toString().trim() ? "+dirty" : "");
  } catch {
    // Not a git checkout: results still work without a commit label.
  }
  const results = [];
  for (const mode of cfg.modes) {
    for (const q of questions) {
      process.stderr.write(`[${cfg.label}] ${mode} ${q.id} ... `);
      const row = { id: q.id, category: q.category, language: q.language, question: q.question, mode };
      try {
        const run = cfg.baseline ? await runBaseline(cookie, q, mode) : await runCurrent(cookie, q, mode);
        const scores = run.report ? await grade(q, run.report) : { accuracy: null, completeness: null, sources: null };
        Object.assign(row, { ...run, judge: scores });
        process.stderr.write(`${run.status}, ${run.sources} sources, ${run.durationMs} ms\n`);
      } catch (error) {
        row.error = error instanceof Error ? error.message : String(error);
        process.stderr.write(`FAILED: ${row.error}\n`);
      }
      results.push(row);
    }
  }
  const summary = {};
  for (const mode of cfg.modes) {
    const rows = results.filter((r) => r.mode === mode && !r.error);
    summary[mode] = {
      questions: rows.length,
      failed: results.filter((r) => r.mode === mode && r.error).length,
      sources: round(avg(rows.map((r) => r.sources))),
      domains: round(avg(rows.map((r) => r.domains))),
      verifiedPct: round(avg(rows.map((r) => r.verifiedPct))),
      totalTokens: round(avg(rows.map((r) => r.totalTokens)), 0),
      durationMs: round(avg(rows.map((r) => r.durationMs)), 0),
      accuracy: round(avg(rows.map((r) => r.judge?.accuracy))),
      completeness: round(avg(rows.map((r) => r.judge?.completeness))),
      sourcesScore: round(avg(rows.map((r) => r.judge?.sources))),
    };
  }
  const out = { label: cfg.label, commit, baseline: cfg.baseline, startedAt: new Date().toISOString(), summary, results };
  const outPath = path.resolve(ROOT, env.EVAL_OUT || `tests/eval/results-${cfg.label}.json`);
  await writeFile(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log(`\n${cfg.label} @ ${commit}\n`);
  console.log(table(cfg.modes.map((mode) => {
    const s = summary[mode];
    return [mode, s.questions, s.failed, s.sources ?? "n/a", s.domains ?? "n/a", s.verifiedPct ?? "n/a", s.totalTokens ?? "n/a", s.durationMs ?? "n/a", s.accuracy ?? "n/a", s.completeness ?? "n/a", s.sourcesScore ?? "n/a"];
  }), ["mode", "n", "failed", "sources", "domains", "verified %", "tokens", "ms", "accuracy", "completeness", "sources score"]));
  console.log(`\nSaved to ${outPath}`);
  if (results.some((r) => r.error)) process.exitCode = 1;
}

await main();
