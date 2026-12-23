import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, AlertTriangle, CheckCircle2, Loader2, Trash2, Wrench, type LucideIcon } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState, Tabs } from "@/components/ui/Controls";
import { RunCard } from "@/components/agents/RunCard";
import { useWorkspace } from "@/lib/workspace";
import { navigate } from "@/lib/router";

function Stat({ icon: Icon, label, value, tone }: { icon: LucideIcon; label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
      <div className="flex items-center gap-1.5 text-xs text-muted"><Icon size={13} className={tone} aria-hidden /> {label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
    </div>
  );
}

export function ActivityPage() {
  const { runs, agents, cancelRun, clearRuns } = useWorkspace();
  const [tab, setTab] = useState<"all" | "running" | "done" | "error">("all");
  const filtered = runs.filter((r) => tab === "all" || (tab === "done" ? r.status === "done" : tab === "error" ? r.status === "error" || r.status === "cancelled" : r.status === tab));
  const running = runs.filter((r) => r.status === "running").length;
  const done = runs.filter((r) => r.status === "done").length;
  const failed = runs.filter((r) => r.status === "error").length;
  const calls = runs.reduce((n, r) => n + r.events.filter((e) => ["tool", "file", "search"].includes(e.kind)).length, 0);

  return (
    <>
      <PageHeader title="Agent activity" subtitle="Execution, tool calls, and errors" actions={runs.length > 0 && <Button icon={Trash2} onClick={clearRuns} className="hidden sm:inline-flex">Clear finished</Button>} />
      <PageBody>
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat icon={Loader2} label="Running" value={running} tone="text-accent" />
          <Stat icon={CheckCircle2} label="Completed" value={done} tone="text-success" />
          <Stat icon={AlertTriangle} label="Failed" value={failed} tone="text-danger" />
          <Stat icon={Wrench} label="Tool calls" value={calls} />
        </div>
        <Tabs value={tab} onChange={setTab} className="mb-5" options={[{ value: "all", label: "All", count: runs.length }, { value: "running", label: "Running", count: running }, { value: "done", label: "Completed", count: done }, { value: "error", label: "Failed" }]} />
        {filtered.length === 0 ? (
          <EmptyState icon={Activity} title={runs.length ? "Nothing in this view" : "No agent activity yet"} description={runs.length ? "Try another filter." : "Start a run from the Agents page and every step will stream in here."} action={!runs.length && <Button variant="primary" onClick={() => navigate("/agents")}>Go to agents</Button>} />
        ) : (
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {filtered.map((r) => (
                <motion.div key={r.id} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                  <RunCard run={r} agent={agents.find((a) => a.id === r.agentId)} onCancel={cancelRun} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </PageBody>
    </>
  );
}
