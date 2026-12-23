import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Brain, Check, ChevronRight, CircleSlash, FileText, Search, Square, Terminal, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import type { Agent, AgentRun, RunEvent } from "@/lib/types";
import { Badge, Progress, Spinner, StatusDot } from "@/components/ui/Controls";
import { Button } from "@/components/ui/Button";
import { duration, timeAgo } from "@/lib/format";
import { ease } from "@/lib/motion";

const icons: Record<RunEvent["kind"], LucideIcon> = { think: Brain, tool: Terminal, file: FileText, search: Search, error: AlertCircle, done: Check };

export function useNow(active: boolean) {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const i = window.setInterval(() => setN(Date.now()), 500);
    return () => window.clearInterval(i);
  }, [active]);
  return n;
}

const tone = { running: "accent", done: "success", error: "danger", cancelled: "neutral" } as const;
const label = { running: "Running", done: "Completed", error: "Failed", cancelled: "Cancelled" };

export function RunCard({ run, agent, onCancel, defaultOpen }: { run: AgentRun; agent?: Agent; onCancel?: (id: string) => void; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? run.status === "running");
  const now = useNow(run.status === "running");
  const elapsed = (run.endedAt ?? now) - run.startedAt;
  const toolCalls = run.events.filter((e) => e.kind === "tool" || e.kind === "file" || e.kind === "search").length;

  return (
    <div className="rounded-xl border border-border bg-surface shadow-xs">
      <div className="flex items-start gap-3 p-4">
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Collapse run" : "Expand run"} className="mt-0.5 rounded p-0.5 text-subtle hover:text-fg">
          <motion.span animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.15 }} className="inline-flex"><ChevronRight size={15} aria-hidden /></motion.span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <StatusDot status={run.status} />
            <span className="text-[13px] font-medium">{agent?.name ?? "Deleted agent"}</span>
            <Badge tone={tone[run.status]}>{label[run.status]}</Badge>
            <span className="text-xs text-subtle">{timeAgo(run.startedAt)}</span>
          </div>
          <p className="mt-1 break-words text-[13px] text-muted">{run.task}</p>
          <div className="mt-3 flex items-center gap-3">
            <Progress value={run.progress} tone={run.status === "error" ? "danger" : run.status === "done" ? "success" : "accent"} className="max-w-xs flex-1" />
            <span className="font-mono text-2xs text-subtle">{run.progress}%</span>
            <span className="font-mono text-2xs text-subtle">{duration(elapsed)}</span>
            <span className="hidden text-2xs text-subtle sm:inline">{toolCalls} tool call{toolCalls === 1 ? "" : "s"}</span>
          </div>
        </div>
        {run.status === "running" && onCancel && (
          <Button size="sm" icon={Square} onClick={() => onCancel(run.id)}>Stop</Button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: ease.out }} className="overflow-hidden">
            <ol className="border-t border-border px-4 py-3">
              {run.events.length === 0 && <li className="py-1 text-xs text-subtle">Waiting for the first step…</li>}
              {run.events.map((e, i) => {
                const Icon = icons[e.kind] ?? Wrench;
                return (
                  <motion.li key={e.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="relative flex items-start gap-3 pb-3 last:pb-0">
                    {i < run.events.length - 1 && <span className="absolute left-[9px] top-5 h-full w-px bg-border" aria-hidden />}
                    <span className={cn("relative z-10 mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border bg-surface", e.status === "error" ? "border-danger/40 text-danger" : e.status === "running" ? "border-accent/40 text-accent" : "border-border text-muted")}>
                      {e.status === "running" ? <Spinner size={11} /> : e.status === "error" && e.kind !== "error" ? <CircleSlash size={11} aria-hidden /> : <Icon size={11} aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className={cn("font-mono text-[13px]", e.status === "error" ? "text-danger" : "text-fg")}>{e.label}</span>
                        {e.detail && <span className={cn("truncate text-xs", e.status === "error" ? "text-danger" : "text-subtle")}>{e.detail}</span>}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-2xs text-subtle">+{duration(e.at - run.startedAt)}</span>
                  </motion.li>
                );
              })}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
