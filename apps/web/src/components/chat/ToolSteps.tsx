import { AlertCircle, Ban, Check, ChevronRight, FilePen, FileText, Files, Globe, Puzzle, Search, ShieldQuestion, Terminal, Wrench, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { ToolStep } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { ease } from "@/lib/motion";
import { decide } from "@/lib/runs";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/Button";
import { Badge, Spinner } from "@/components/ui/Controls";

const ICONS: Record<string, LucideIcon> = {
  list_files: Files, read_file: FileText, write_file: FilePen, run_command: Terminal, web_search: Search, open_url: Globe, use_skill: Puzzle,
};

function Step({ conversationId, step }: { conversationId: string; step: ToolStep }) {
  const { t, error } = useI18n();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const pending = step.status === "pending_approval";
  // A pending approval is always expanded: the user must see what they approve.
  const open = pending || (toggled ?? false);
  const Icon = ICONS[step.tool] ?? Wrench;
  const summary = String(step.input.command ?? step.input.path ?? step.input.query ?? step.input.url ?? step.input.name ?? "");
  const answer = (approved: boolean) => decide(conversationId, step.id, approved).catch((e) => setFailure(error(e)));
  return (
    <li className={cn("tool-step overflow-hidden rounded-lg border bg-surface", pending ? "border-warning/50" : "border-border")} data-status={step.status}>
      <button type="button" aria-expanded={open} onClick={() => setToggled(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]">
        <ChevronRight size={14} className={cn("shrink-0 text-subtle transition-transform", open && "rotate-90")} aria-hidden />
        <Icon size={14} className="shrink-0 text-muted" aria-hidden />
        <code className="shrink-0 font-mono text-xs">{step.tool}</code>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-subtle">{summary}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
          {step.status === "running" ? <Spinner size={12} className="text-accent" />
            : pending ? <ShieldQuestion size={13} className="text-warning" aria-hidden />
            : step.status === "done" ? <Check size={13} className="text-success" aria-hidden />
            : step.status === "error" ? <AlertCircle size={13} className="text-danger" aria-hidden />
            : <Ban size={13} className="text-subtle" aria-hidden />}
          <span className="max-sm:sr-only">{t.steps[step.status]}</span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.2, ease: ease.out }} className="overflow-hidden">
            <div className="space-y-2 border-t border-border px-3 py-2.5">
              <pre className="m-0 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md bg-code p-2.5 font-mono text-xs">
                {Object.entries(step.input).map(([key, value]) => `${key}: ${String(value)}`).join("\n")}
              </pre>
              {step.output && <pre className="step-output m-0 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-term p-2.5 font-mono text-xs text-term-fg">{step.output}</pre>}
              {pending && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" icon={Check} onClick={() => void answer(true)}>{t.steps.approve}</Button>
                  <Button size="sm" onClick={() => void answer(false)}>{t.steps.deny}</Button>
                  <Badge tone="warning">{t.steps.review}</Badge>
                </div>
              )}
              {failure && <p className="text-xs text-danger" role="alert">{failure}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

export function ToolSteps({ conversationId, steps }: { conversationId: string; steps: ToolStep[] }) {
  if (!steps.length) return null;
  return <ul className="mb-3 space-y-1.5">{steps.map((s) => <Step key={s.id} conversationId={conversationId} step={s} />)}</ul>;
}
