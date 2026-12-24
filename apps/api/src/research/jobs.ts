/** Research jobs: run in the background, store every event, and fan it out to live listeners. */
import type { Context } from "../context.js";
import { AppError } from "../errors.js";
import { describe } from "../errors-text.js";
import { research } from "../research.js";
import type { Model } from "./model.js";
import { addSource, appendEvent, finishRun, type ResearchEvent, type Run, type StoredEvent } from "./store.js";

interface Job {
  userId: string;
  abort: AbortController;
  listeners: Set<(event: StoredEvent) => void>;
  /** Set when the run is deleted: the job must not write anything more. */
  closed: boolean;
  done: Promise<void>;
}

const jobs = new Map<string, Job>();

export const isActive = (runId: string) => jobs.has(runId);

export function subscribe(runId: string, listener: (event: StoredEvent) => void): () => void {
  const job = jobs.get(runId);
  if (!job) return () => {};
  job.listeners.add(listener);
  return () => void job.listeners.delete(listener);
}

export function startResearch(ctx: Context, run: Run, model: Model | undefined, providerName?: string): void {
  const abort = new AbortController();
  const job: Job = { userId: run.userId, abort, listeners: new Set(), closed: false, done: Promise.resolve() };
  jobs.set(run.id, job);

  const emit = async (event: ResearchEvent) => {
    if (job.closed) return;
    try {
      const seq = await appendEvent(ctx, run, event);
      const stored = { ...event, seq } as StoredEvent;
      for (const listener of job.listeners) listener(stored);
    } catch (error) {
      console.error("research: could not store event:", (error as Error).message);
    }
  };
  // Events are stored one at a time, in the order the pipeline sent them.
  let chain = Promise.resolve();
  const send = (event: ResearchEvent) => { chain = chain.then(() => emit(event)); };

  job.done = (async () => {
    const report: string[] = [];
    let sources = 0;
    try {
      await research(ctx, run.question, model, (event) => {
        if (event.type === "text") report.push(event.delta);
        send(event);
      }, abort.signal, async (source) => {
        sources++;
        if (!job.closed) await addSource(ctx, run, source);
      });
      await chain;
      await finishRun(ctx, run, "done", { report: report.join(""), answerStatus: !sources ? "none" : model ? "full" : "partial" });
      await emit({ type: "done", status: "done" });
    } catch (error) {
      await chain;
      if (abort.signal.aborted) {
        await finishRun(ctx, run, "cancelled").catch(() => {});
        await emit({ type: "done", status: "cancelled" });
      } else {
        const message = error instanceof AppError ? describe(error.code, providerName ?? "Search")
          : error instanceof Error ? error.message.slice(0, 400) : "The research failed.";
        await emit({ type: "error", message });
        await finishRun(ctx, run, "failed", { error: message }).catch(() => {});
        await emit({ type: "done", status: "failed" });
      }
    } finally {
      jobs.delete(run.id);
      job.listeners.clear();
    }
  })();
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stops a job and waits a moment for it to settle. */
export async function cancelResearch(runId: string): Promise<boolean> {
  const job = jobs.get(runId);
  if (!job) return false;
  job.abort.abort();
  await Promise.race([job.done, wait(3_000)]);
  return true;
}

/** Called before a run is deleted: the job stops and stops writing at once. */
export async function stopForDelete(runId: string): Promise<void> {
  const job = jobs.get(runId);
  if (!job) return;
  job.closed = true;
  job.abort.abort();
  await Promise.race([job.done, wait(3_000)]);
  jobs.delete(runId);
}
