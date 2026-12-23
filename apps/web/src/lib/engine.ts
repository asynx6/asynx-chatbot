import { api, stream, toBase64 } from "./api";
import { approvals } from "./approvals";
import { FILES_CHANGED } from "./events";
import type { AttachmentMeta, Message, Mode, Phase, Settings, Step, StepKind } from "./types";
import type { ModelOption } from "./settings";

export interface Hooks {
  phase: (p: Phase) => void;
  addStep: (kind: StepKind, label: string, detail?: string) => string;
  endStep: (id: string, status?: "done" | "error", detail?: string) => void;
  text: (delta: string) => void;
  sources: (s: NonNullable<Message["sources"]>) => void;
}

export interface RunInput {
  history: Message[];
  settings: Settings;
  model: ModelOption;
  webSearch: boolean;
  mode: Mode;
  projectInstructions?: string;
  contextFiles?: string[];
  skills: string[];
  signal: AbortSignal;
  hooks: Hooks;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        rej(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });

export class EngineError extends Error {}

/* ───────────────────────── Demo engine ───────────────────────── */

function demoAnswer(prompt: string, mode: Mode, web: boolean): string {
  const p = prompt.toLowerCase();
  if (mode === "plan") {
    return `Here is a proposed plan for: **${prompt.slice(0, 80)}**

1. **Clarify scope** — list inputs, outputs, and constraints.
2. **Gather context** — review the relevant files and prior decisions.
3. **Draft the approach** — choose the simplest design that meets the constraints.
4. **Implement in small steps** — each step independently testable.
5. **Verify** — run tests, review the diff, and document follow-ups.

Let me know which step to start with, or switch to **Agent** mode to execute the plan.`;
  }
  if (/(code|function|hook|script|react|python|typescript|javascript|sql|bash|regex|implement)/.test(p)) {
    return `Here is a clean, typed implementation you can adapt:

\`\`\`ts
type Task<T> = () => Promise<T>;

/** Runs tasks with a fixed concurrency limit, preserving result order. */
export async function pool<T>(tasks: Task<T>[], limit = 4): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;

  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}
\`\`\`

### How it works

- Each worker pulls the next index until the queue is empty
- Results are written by index, so ordering is stable
- A rejected task rejects the whole pool; wrap tasks with \`try/catch\` if you prefer partial results

\`\`\`bash
npx tsx pool.test.ts
\`\`\`

> This is the built-in demo engine. Connect a provider in **Settings > Models** to get real model output.`;
  }
  if (/(compare|table|versus|vs\b|difference|pros)/.test(p)) {
    return `Here is a side-by-side comparison:

| Criteria | Option A | Option B |
| --- | --- | --- |
| Setup effort | Low | Medium |
| Flexibility | Moderate | High |
| Cost at scale | Higher | Lower |
| Maintenance | Managed | Self-hosted |

**Takeaway:** choose A to ship quickly, B when you expect to outgrow defaults.

> This answer comes from the built-in demo engine. Connect a provider in **Settings > Models** for real responses.`;
  }
  return `Thanks for the question. ${web ? "I checked a few sources and summarized what they agree on." : "Here is a concise way to think about it."}

## Summary

Start from the outcome you want, then work backwards to the smallest set of changes that gets you there.

- **Define success** — one measurable result
- **Find the constraint** — time, cost, or risk, usually only one dominates
- **Ship a thin slice** — validate before polishing

### Next steps

1. Write down the decision you need to make
2. List two alternatives and their trade-offs
3. Pick one and set a review date

*You are in demo mode, so this reply is scripted. Add an API key in **Settings > Models** to talk to a real model. Try asking for code or a comparison table to see richer formatting, or type \`/error\` to preview the error state.*`;
}

const DEMO_SOURCES = [
  { title: "Documentation overview", url: "https://developer.mozilla.org/", domain: "developer.mozilla.org" },
  { title: "Learn the fundamentals", url: "https://react.dev/learn", domain: "react.dev" },
  { title: "Engineering handbook", url: "https://web.dev/", domain: "web.dev" },
];

async function runDemo(i: RunInput) {
  const { hooks, signal } = i;
  const last = [...i.history].reverse().find((m) => m.role === "user");
  const prompt = last?.content ?? "";
  const reasoning = i.model.id === "reasoning";
  const speed = reasoning ? 1.4 : 1;

  hooks.phase("thinking");
  const t = hooks.addStep("think", "Thinking through the request");
  await sleep(700 * speed, signal);
  hooks.endStep(t);

  if (/\/error/.test(prompt)) throw new EngineError("Demo error: the provider returned 503 Service Unavailable. This is a simulated failure.");

  if (i.webSearch) {
    hooks.phase("searching");
    const s = hooks.addStep("search", "Searching the web", prompt.slice(0, 60));
    await sleep(1100, signal);
    hooks.endStep(s, "done", "3 results");
    const r = hooks.addStep("file", "Reading top results");
    await sleep(700, signal);
    hooks.endStep(r);
    hooks.sources(DEMO_SOURCES);
  }
  if (i.mode === "agent") {
    hooks.phase("tool");
    const a = hooks.addStep("file", "Scanning workspace files", "6 files");
    await sleep(800, signal);
    hooks.endStep(a);
    const b = hooks.addStep("tool", "Running analysis", "sandbox");
    await sleep(900, signal);
    hooks.endStep(b);
  }

  hooks.phase("generating");
  const w = hooks.addStep("write", "Writing response");
  const answer = demoAnswer(prompt, i.mode, i.webSearch);
  const tokens = answer.match(/\s+|[^\s]{1,6}/g) ?? [];
  for (let k = 0; k < tokens.length; k += 3) {
    hooks.text(tokens.slice(k, k + 3).join(""));
    await sleep(18 * speed, signal);
  }
  hooks.endStep(w);
}

/* ───────────────────── OpenAI-compatible engine ───────────────────── */

function buildSystem(i: RunInput): string {
  const s = i.settings;
  const parts = [s.systemPrompt];
  if (s.displayName && s.displayName !== "You") parts.push(`The user's name is ${s.displayName}.`);
  if (s.about) parts.push(`About the user: ${s.about}`);
  parts.push({ concise: "Keep answers brief.", balanced: "Balance brevity and completeness.", detailed: "Give thorough, detailed answers." }[s.responseStyle]);
  if (i.mode === "plan") parts.push("Respond with a step-by-step plan only; do not execute it.");
  if (i.mode === "agent") parts.push("Work autonomously: break the task down and report results with next actions.");
  if (i.projectInstructions) parts.push(`Project instructions: ${i.projectInstructions}`);
  if (i.skills.length) parts.push(`Enabled skills: ${i.skills.join(", ")}.`);
  return parts.join("\n\n");
}

function withAttachments(content: string, atts?: AttachmentMeta[]) {
  if (!atts?.length) return content;
  const blocks = atts.map((a) => (a.text ? `\n\n[Attached file: ${a.name}]\n${a.text}` : `\n\n[Attached ${a.kind}: ${a.name} (content not included)]`));
  return content + blocks.join("");
}

async function images(atts?: AttachmentMeta[]) {
  const out: { mime: string; data: string }[] = [];
  for (const a of atts ?? []) {
    if (!a.previewUrl || a.size > 4_000_000) continue;
    const blob = await (await fetch(a.previewUrl)).blob();
    if (/^image\/(png|jpeg|gif|webp)$/.test(blob.type)) out.push({ mime: blob.type, data: await toBase64(blob) });
  }
  return out.slice(0, 8);
}

export type RunEventMessage =
  | { type: "step"; id: string; kind: Step["kind"]; label: string; detail?: string }
  | { type: "stepEnd"; id: string; status: "done" | "error"; detail?: string }
  | { type: "text"; delta: string }
  | { type: "sources"; sources: NonNullable<Message["sources"]> }
  | { type: "approve"; runId: string; callId: string; title: string; description: string }
  | { type: "files" }
  | { type: "error"; message: string }
  | { type: "done" };

/** Runs a model on the server, which also executes any tools it calls. */
export async function runOnServer(body: unknown, signal: AbortSignal, on: (event: RunEventMessage) => void) {
  let finished = false;
  await stream<RunEventMessage>("/api/runs", body, signal, (e) => {
    if (e.type === "error") throw new EngineError(e.message);
    if (e.type === "done") finished = true;
    else if (e.type === "files") window.dispatchEvent(new Event(FILES_CHANGED));
    else if (e.type === "approve") {
      const item = { title: e.title, description: e.description, answer: (approved: boolean) => void api(`/api/runs/${e.runId}/approve`, "POST", { callId: e.callId, approved }).catch(() => {}) };
      approvals.ask(item);
      signal.addEventListener("abort", () => approvals.settle(item, false), { once: true });
    } else on(e);
  });
  if (!finished) throw new EngineError("The connection to the server was interrupted.");
}

export function checkProvider(p: ModelOption["provider"]) {
  if (!p.baseUrl) throw new EngineError(`${p.name} has no base URL. Add one in Settings > Models.`);
  if (!p.apiKey && p.id !== "ollama" && !/localhost|127\.0\.0\.1/.test(p.baseUrl)) throw new EngineError(`${p.name} needs an API key. Add one in Settings > Models.`);
}

/** The capabilities the Tools and Permissions settings leave switched on. */
export function capabilities(s: Settings, wanted: ("search" | "files" | "terminal" | "code")[]) {
  return wanted.filter((c) =>
    c === "search" ? s.tools.webSearch && s.permissions.network !== "deny"
    : c === "files" ? s.tools.fileAccess
    : c === "terminal" ? s.tools.terminal && s.permissions.terminal !== "deny"
    : s.tools.codeExec && s.permissions.terminal !== "deny");
}

async function runModel(i: RunInput) {
  const { hooks, signal, settings: s, model } = i;
  const p = model.provider;
  checkProvider(p);

  hooks.phase("thinking");
  const history = i.history.filter((m) => m.content || m.role === "user");
  const messages = await Promise.all(history.map(async (m, index) => {
    const pictures = index === history.length - 1 ? await images(m.attachments) : [];
    return { role: m.role, content: withAttachments(m.content, m.attachments), ...(pictures.length && { images: pictures }) };
  }));

  const steps = new Map<string, string>();
  await runOnServer(
    {
      provider: { name: p.name, baseUrl: p.baseUrl, apiKey: p.apiKey },
      model: model.id,
      system: buildSystem(i),
      messages,
      temperature: s.temperature,
      maxTokens: s.maxTokens,
      stream: s.stream,
      capabilities: capabilities(s, i.mode === "agent" ? (i.webSearch ? ["search", "files", "terminal", "code"] : ["files", "terminal", "code"]) : i.webSearch ? ["search"] : []),
      permissions: s.permissions,
      contextFiles: i.contextFiles ?? [],
    },
    signal,
    (e) => {
      if (e.type === "step") {
        hooks.phase(e.kind === "think" ? "thinking" : e.kind === "search" ? "searching" : e.kind === "write" ? "generating" : "tool");
        steps.set(e.id, hooks.addStep(e.kind, e.label, e.detail));
      } else if (e.type === "stepEnd") {
        const id = steps.get(e.id);
        if (id) hooks.endStep(id, e.status, e.detail);
      } else if (e.type === "text") hooks.text(e.delta);
      else if (e.type === "sources") hooks.sources(e.sources);
    },
  );
}

export async function runCompletion(i: RunInput) {
  if (i.model.provider.kind === "demo") return runDemo(i);
  return runModel(i);
}

export type { Step };

/** Test a provider connection by listing models. */
export async function testProvider(baseUrl: string, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    return await api("/api/provider/test", "POST", { name: "The provider", baseUrl, apiKey });
  } catch {
    return { ok: false, message: "Could not reach the AsynxChat server" };
  }
}
