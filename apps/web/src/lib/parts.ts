import type { Message, MessagePart, Step } from "./types";

const INTERNAL_LABEL = /^(contacting\b|writing response\b|reviewing results\b)/i;

/** Internal progress steps stay out of the chat and only drive the running indicator. */
export function isInternalStep(s: Pick<Step, "kind" | "label">): boolean {
  return s.kind === "think" || s.kind === "write" || INTERNAL_LABEL.test(s.label.trim());
}

export function appendText(parts: MessagePart[] | undefined, delta: string): MessagePart[] {
  const list = parts ?? [];
  const last = list.at(-1);
  if (last?.type === "text") return [...list.slice(0, -1), { type: "text", text: last.text + delta }];
  return [...list, { type: "text", text: delta }];
}

export function addStepPart(parts: MessagePart[] | undefined, step: Step): MessagePart[] {
  const list = parts ?? [];
  if (isInternalStep(step)) return list;
  return [...list, { type: "step", step }];
}

export function endStepPart(parts: MessagePart[] | undefined, id: string, status: Step["status"], at: number, detail?: string): MessagePart[] {
  return (parts ?? []).map((p) =>
    p.type === "step" && p.step.id === id
      ? { ...p, step: { ...p.step, status, endedAt: p.step.endedAt ?? at, ...(detail !== undefined ? { detail } : {}) } }
      : p,
  );
}

export function settleParts(parts: MessagePart[] | undefined, status: "done" | "error", at: number): MessagePart[] {
  return (parts ?? []).map((p) =>
    p.type === "step" && p.step.status === "running" ? { ...p, step: { ...p.step, status, endedAt: at } } : p,
  );
}

/** Old messages stored only a flat steps array and content; keep them readable. */
export function legacyParts(m: Pick<Message, "steps" | "content">): MessagePart[] {
  const out: MessagePart[] = [];
  for (const step of m.steps ?? []) if (!isInternalStep(step)) out.push({ type: "step", step });
  if (m.content) out.push({ type: "text", text: m.content });
  return out;
}
