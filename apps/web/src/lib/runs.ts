/** Conversation state lives outside React so a stream keeps running while the user navigates. */
import { useSyncExternalStore } from "react";
import type { Message, RunInput, StreamEvent, ToolStep } from "../../../../packages/shared/src";
import { api, ApiError, stream } from "./api";

export interface Thread {
  messages: Message[];
  loaded: boolean;
  running: boolean;
  error: string | null;
  /** Increments whenever the workspace may have changed. */
  workspaceVersion: number;
}

const EMPTY: Thread = { messages: [], loaded: false, running: false, error: null, workspaceVersion: 0 };
const threads = new Map<string, Thread>();
const listeners = new Set<() => void>();
/** Latest load or run per conversation; older responses are discarded. */
const generations = new Map<string, number>();
const advance = (id: string) => {
  const next = (generations.get(id) ?? 0) + 1;
  generations.set(id, next);
  return next;
};

function patch(id: string, change: (thread: Thread) => Partial<Thread>) {
  const current = threads.get(id) ?? EMPTY;
  threads.set(id, { ...current, ...change(current) });
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useThread = (id: string | undefined) =>
  useSyncExternalStore(subscribe, () => (id ? threads.get(id) ?? EMPTY : EMPTY));

export function clearThreads() {
  threads.clear();
}

export async function loadThread(id: string) {
  if (threads.get(id)?.running) return;
  const generation = advance(id);
  try {
    const data = await api<{ messages: Message[] }>(`/api/conversations/${id}`);
    if (generations.get(id) === generation) patch(id, () => ({ messages: data.messages, loaded: true }));
  } catch (error) {
    if (generations.get(id) === generation) patch(id, () => ({ loaded: true, error: (error as ApiError).code }));
  }
}

const updateLast = (id: string, change: (message: Message) => Message) =>
  patch(id, (t) => ({ messages: t.messages.map((m, i) => (i === t.messages.length - 1 ? change(m) : m)) }));

const upsertStep = (steps: ToolStep[], step: ToolStep) =>
  steps.some((s) => s.id === step.id) ? steps.map((s) => (s.id === step.id ? step : s)) : [...steps, step];

function apply(id: string, event: StreamEvent) {
  switch (event.type) {
    case "message.started":
      return patch(id, (t) => ({
        messages: [...t.messages, ...(event.userMessage ? [event.userMessage] : []), event.message],
      }));
    case "message.delta":
      return updateLast(id, (m) => ({ ...m, content: m.content + event.delta }));
    case "tool.updated":
      updateLast(id, (m) => ({ ...m, steps: upsertStep(m.steps, event.step) }));
      return patch(id, (t) => ({ workspaceVersion: t.workspaceVersion + 1 }));
    case "tool.output":
      return updateLast(id, (m) => ({
        ...m,
        steps: m.steps.map((s) => (s.id === event.stepId ? { ...s, output: (s.output + event.chunk).slice(-30_000) } : s)),
      }));
    case "message.completed":
      return updateLast(id, () => event.message);
  }
}

export async function startRun(id: string, input: RunInput): Promise<void> {
  advance(id);
  patch(id, (t) => {
    let messages = t.messages;
    if (input.editMessageId) messages = messages.slice(0, messages.findIndex((m) => m.id === input.editMessageId));
    else if (!input.content && messages.at(-1)?.role === "assistant") messages = messages.slice(0, -1);
    return { messages, running: true, loaded: true, error: null };
  });
  let failure: string | null = null;
  try {
    await stream<StreamEvent>(`/api/conversations/${id}/runs`, input, (event) => apply(id, event));
  } catch (error) {
    failure = error instanceof ApiError ? error.code : "network";
  }
  // The server copy is authoritative, especially after an interrupted stream.
  patch(id, (t) => ({ running: false, error: failure, workspaceVersion: t.workspaceVersion + 1 }));
  await loadThread(id);
}

export const stopRun = (id: string) => api(`/api/conversations/${id}/stop`, "POST");
export const decide = (id: string, stepId: string, approved: boolean) =>
  api(`/api/conversations/${id}/approvals/${stepId}`, "POST", { approved });

export const updateMessage = (id: string, messageId: string, change: Partial<Message>) =>
  patch(id, (t) => ({ messages: t.messages.map((m) => (m.id === messageId ? { ...m, ...change } : m)) }));

export const useRunning = (id: string) => useSyncExternalStore(subscribe, () => threads.get(id)?.running ?? false);
