import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Brain, Check, ChevronRight, FileText, PenLine, Search, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import type { Message, Phase, Step, StepKind } from "@/lib/types";
import { Spinner } from "@/components/ui/Controls";
import { duration } from "@/lib/format";
import { ease } from "@/lib/motion";

const kindIcon: Record<StepKind, LucideIcon> = { think: Brain, search: Search, tool: Wrench, file: FileText, write: PenLine };
const phaseLabel: Record<Phase, string> = { thinking: "Thinking", searching: "Searching the web", tool: "Running tools", generating: "Generating" };
const phaseIcon: Record<Phase, LucideIcon> = { thinking: Brain, searching: Search, tool: Wrench, generating: PenLine };

/** Pulsing three-dot indicator. */
export function Dots() {
  return (
    <span className="inline-flex items-center gap-[3px]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span key={i} className="h-1 w-1 rounded-full bg-current" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.18, ease: "easeInOut" }} />
      ))}
    </span>
  );
}

export function PhaseIndicator({ phase }: { phase: Phase }) {
  const Icon = phaseIcon[phase];
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted" role="status" aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={phase} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }} className="inline-flex items-center gap-2">
          <Icon size={14} className="text-accent" aria-hidden />
          <span className="font-medium">{phaseLabel[phase]}</span>
        </motion.span>
      </AnimatePresence>
      <Dots />
    </div>
  );
}

function StepRow({ s }: { s: Step }) {
  const Icon = kindIcon[s.kind];
  return (
    <motion.li layout initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }} className="flex items-center gap-2.5 py-1 text-[13px]">
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        {s.status === "running" ? <Spinner size={13} className="text-accent" /> : s.status === "error" ? <AlertCircle size={13} className="text-danger" aria-hidden /> : <Check size={13} className="text-success" aria-hidden />}
      </span>
      <Icon size={13} className="shrink-0 text-subtle" aria-hidden />
      <span className={cn("shrink-0", s.status === "running" ? "text-fg" : "text-muted")}>{s.label}</span>
      {s.detail && <span className="min-w-0 truncate font-mono text-xs text-subtle">{s.detail}</span>}
      {s.endedAt && <span className="ml-auto shrink-0 pl-2 font-mono text-2xs text-subtle">{duration(s.endedAt - s.startedAt)}</span>}
    </motion.li>
  );
}


const statusLabel: Record<Step["status"], string> = { running: "Running", done: "Done", error: "Failed" };

/** A compact expandable card for one tool step, shown inline in the reply. */
export function StepCard({ s }: { s: Step }) {
  const [open, setOpen] = useState(false);
  const Icon = kindIcon[s.kind];
  const status = statusLabel[s.status];
  return (
    <div className="my-1.5 overflow-hidden rounded-lg border border-border bg-surface/70 text-[13px]" data-step-status={s.status}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${s.label}: ${status}`} className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          {s.status === "running" ? <Spinner size={13} className="text-accent" /> : s.status === "error" ? <AlertCircle size={13} className="text-danger" aria-hidden /> : <Check size={13} className="text-success" aria-hidden />}
        </span>
        <Icon size={13} className="shrink-0 text-subtle" aria-hidden />
        <span className={cn("shrink-0 font-medium", s.status === "running" ? "text-fg" : "text-muted")}>{s.label}</span>
        {s.detail && <span className="min-w-0 flex-1 truncate font-mono text-xs text-subtle">{s.detail}</span>}
        <span className="sr-only">{status}</span>
        {s.endedAt && <span className="ml-auto shrink-0 pl-2 font-mono text-2xs text-subtle">{duration(s.endedAt - s.startedAt)}</span>}
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.15 }} className="inline-flex shrink-0 text-subtle">
          <ChevronRight size={13} aria-hidden />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: ease.out }} className="overflow-hidden">
            <div className="border-t border-border px-3 py-2 text-xs text-muted">
              <p className="whitespace-pre-wrap break-words font-mono text-subtle">{s.detail || "No details"}</p>
              <p className="mt-1 text-2xs text-subtle">{status}{s.endedAt ? ` · ${duration(s.endedAt - s.startedAt)}` : ""}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Collapsible record of what the assistant did (thinking, searching, tools). */
export function StepsPanel({ m }: { m: Message }) {
  const steps = m.steps ?? [];
  const streaming = m.status === "streaming";
  const [manual, setManual] = useState<boolean | null>(null);
  if (!steps.length) return null;
  const open = manual ?? streaming;
  const total = steps.length;
  const last = steps[total - 1];
  const t0 = steps[0].startedAt;
  const t1 = steps.reduce((a, s) => Math.max(a, s.endedAt ?? 0), 0);
  const hasErr = steps.some((s) => s.status === "error");
  return (
    <div className="mb-3">
      <button onClick={() => setManual(!open)} aria-expanded={open} className="group flex items-center gap-1.5 rounded-md py-0.5 text-[13px] text-muted transition-colors hover:text-fg">
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.15 }} className="inline-flex">
          <ChevronRight size={14} aria-hidden />
        </motion.span>
        {streaming ? <span>{last.label}</span> : <span>{hasErr ? "Finished with errors" : `Completed ${total} step${total > 1 ? "s" : ""}`}{t1 ? ` · ${duration(t1 - t0)}` : ""}</span>}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: ease.out }} className="overflow-hidden">
            <ul className="ml-[7px] mt-1 border-l border-border pl-3.5">
              {steps.map((s) => (
                <StepRow key={s.id} s={s} />
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
