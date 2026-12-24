import { CheckCircle2, CircleDashed, Loader2, XCircle } from "lucide-react";
import { Badge, StatusDot } from "@/components/ui/Controls";
import type { ResearchRun, ResearchSource } from "@/lib/types";
import { STATUS } from "./helpers";

function subState(id: number, messages: string[]): "pending" | "running" | "done" | "failed" {
  let state: "pending" | "running" | "done" | "failed" = "pending";
  const start = `Researcher ${id} started:`;
  const end = `Researcher ${id} finished:`;
  const fail = `Researcher ${id} failed:`;
  for (const m of messages) {
    if (m.startsWith(start)) state = "running";
    else if (m.startsWith(end)) state = "done";
    else if (m.startsWith(fail)) state = "failed";
  }
  return state;
}

export function ProgressTab({ run, messages, sources }: { run: ResearchRun; messages: string[]; sources: ResearchSource[] }) {
  const status = STATUS[run.status];
  const subs = run.plan?.subQuestions ?? [];
  const tokens = run.inputTokens + run.outputTokens;
  const icon = (state: string) =>
    state === "done" ? <CheckCircle2 size={14} className="text-success" /> :
    state === "failed" ? <XCircle size={14} className="text-danger" /> :
    state === "running" ? <Loader2 size={14} className="animate-spin text-accent" /> :
    <CircleDashed size={14} className="text-subtle" />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        <span className="inline-flex items-center gap-1 text-2xs text-muted"><StatusDot status={run.status === "interrupted" ? "paused" : run.status === "failed" ? "error" : run.status} /> {run.mode}</span>
        <span className="text-2xs text-muted">{sources.length} page{sources.length === 1 ? "" : "s"} read</span>
        <span className="text-2xs text-muted">{tokens ? `${(run.inputTokens / 1000).toFixed(1)}k in · ${(run.outputTokens / 1000).toFixed(1)}k out tokens` : "tokens are recorded at the end"}</span>
      </div>

      <section>
        <h3 className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-muted">Sub-questions</h3>
        {subs.length ? (
          <ol className="space-y-1">
            {subs.map((s) => {
              const state = subState(s.id, messages);
              const count = run.claims.filter((c) => c.subQuestion === s.id).length;
              return (
                <li key={s.id} className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-2 text-[13px]">
                  <span className="mt-0.5">{icon(state)}</span>
                  <span className="min-w-0 flex-1">{s.question}</span>
                  <span className="shrink-0 text-2xs text-muted">
                    {state === "failed" ? "failed" : run.status !== "running" ? `${count} claim${count === 1 ? "" : "s"}` : state === "running" ? "working" : state === "done" ? "done" : "queued"}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-[13px] text-muted">The plan appears once the lead has split the question.</p>
        )}
      </section>

      {messages.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-muted">Activity</h3>
          <ul className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border p-2 text-2xs text-muted">
            {messages.map((m, i) => <li key={i} className="truncate">{m}</li>)}
          </ul>
        </section>
      )}

      {run.error && (
        <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{run.error}</p>
      )}
    </div>
  );
}
