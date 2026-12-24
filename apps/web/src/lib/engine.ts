import { api, stream, toBase64 } from "./api";
import { approvals } from "./approvals";
import { FILES_CHANGED } from "./events";
import { refreshSkills } from "./skills";
import type { AttachmentMeta, Message, Mode, Phase, SentFile, Settings, Step, StepKind } from "./types";
import type { ModelOption } from "./settings";

export interface Hooks {
  phase: (p: Phase) => void;
  addStep: (kind: StepKind, label: string, detail?: string) => string;
  endStep: (id: string, status?: "done" | "error", detail?: string) => void;
  text: (delta: string) => void;
  sources: (s: NonNullable<Message["sources"]>) => void;
  file: (f: SentFile) => void;
}

export interface RunInput {
  history: Message[];
  settings: Settings;
  model: ModelOption;
  webSearch: boolean;
  mode: Mode;
  projectInstructions?: string;
  contextFiles?: string[];
  researchIds?: string[];
  conversationId?: string;
  team?: unknown[];
  signal: AbortSignal;
  hooks: Hooks;
}

export class EngineError extends Error {}

function buildSystem(i: RunInput): string {
  const s = i.settings;
  const parts = [s.systemPrompt];
  if (s.displayName && s.displayName !== "You") parts.push(`The user's name is ${s.displayName}.`);
  if (s.about) parts.push(`About the user: ${s.about}`);
  parts.push({ concise: "Keep answers brief.", balanced: "Balance brevity and completeness.", detailed: "Give thorough, detailed answers." }[s.responseStyle]);
  if (i.mode === "plan") parts.push("Respond with a step-by-step plan only; do not carry it out. You may search the web to inform the plan.");
  if (i.mode === "agent") parts.push("Work autonomously: break the task down and report results with next actions.");
  if (i.projectInstructions) parts.push(`Project instructions: ${i.projectInstructions}`);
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
  | { type: "attachment"; file: SentFile }
  | { type: "approve"; runId: string; callId: string; title: string; description: string }
  | { type: "files" }
  | { type: "skills" }
  | { type: "error"; message: string }
  | { type: "done" };

/** Runs a model on the server, which also executes any tools it calls. */
export async function runOnServer(body: unknown, signal: AbortSignal, on: (event: RunEventMessage) => void) {
  let finished = false;
  await stream<RunEventMessage>("/api/runs", body, signal, (e) => {
    if (e.type === "error") throw new EngineError(e.message);
    if (e.type === "done") finished = true;
    else if (e.type === "files") window.dispatchEvent(new Event(FILES_CHANGED));
    else if (e.type === "skills") void refreshSkills().catch(() => {});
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
      researchIds: i.researchIds ?? [],
      mcp: s.mcpServers.filter((m) => m.enabled && m.name),
      planOnly: i.mode === "plan",
      subagents: s.tools.subagents && i.mode !== "plan",
      conversationId: i.conversationId,
      team: i.mode === "agent" ? i.team : [],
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
      else if (e.type === "attachment") hooks.file(e.file);
    },
  );
}

export async function runCompletion(i: RunInput) {
  return runModel(i);
}

export type { Step };

/** Test a provider connection by listing models. */
export async function testProvider(baseUrl: string, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    return await api("/api/provider/test", "POST", { name: "The provider", baseUrl, apiKey });
  } catch {
    return { ok: false, message: "Could not reach the Autonix server" };
  }
}
