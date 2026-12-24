import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { Clock, Globe, Search, Trash2 } from "lucide-react";
import { Badge, EmptyState, Input, Skeleton } from "@/components/ui/Controls";
import { IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import type { ResearchSummary } from "@/lib/types";
import { MODE_LABEL, STATUS, when } from "./helpers";

/** The saved research runs, newest first, with search and delete. */
export function HistoryList({ refresh = 0 }: { refresh?: number }) {
  const { toast } = useToast();
  const [runs, setRuns] = useState<ResearchSummary[] | null>(null);
  const [q, setQ] = useState("");
  const [del, setDel] = useState<ResearchSummary | null>(null);

  const load = useCallback(
    async (search: string, quiet: boolean) => {
      try {
        const res = await api<{ runs: ResearchSummary[] }>(`/api/research${search ? `?q=${encodeURIComponent(search)}` : ""}`);
        setRuns(res.runs);
      } catch {
        if (!quiet) toast({ title: "Could not load research history", kind: "error" });
        setRuns((list) => list ?? []);
      }
    },
    [toast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(q.trim(), q !== ""), q ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [q, load, refresh]);

  const remove = async (run: ResearchSummary) => {
    try {
      await api(`/api/research/${run.id}`, "DELETE");
      setRuns((list) => list?.filter((r) => r.id !== run.id) ?? null);
      toast({ title: "Research deleted" });
    } catch {
      toast({ title: "Could not delete the research", kind: "error" });
    }
  };

  if (runs === null)
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );

  if (runs.length === 0 && !q.trim())
    return (
      <EmptyState
        icon={Globe}
        title="No research yet"
        description="Enter a question above. Autonix searches with its own browser, reads the pages, fills the gaps and writes a cited report. Runs keep going when you close the tab."
      />
    );

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <div className="min-w-[200px] flex-1 sm:max-w-xs">
          <Input icon={Search} placeholder="Search research" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search research" />
        </div>
      </div>
      {runs.length === 0 ? (
        <EmptyState icon={Search} title="No matching research" description="Try another word from the question or the title." />
      ) : (
        <motion.ul variants={stagger(0.03)} initial="hidden" animate="show" className="divide-y divide-border rounded-xl border border-border bg-surface">
          {runs.map((run) => (
            <motion.li key={run.id} variants={fadeUp} className="flex items-center gap-2 pr-2">
              <a href={`/research/${run.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors first:rounded-t-xl hover:bg-surface-2">
                <Globe size={15} className="shrink-0 text-subtle" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{run.title || run.question}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-subtle">
                    <span className="truncate">{run.title ? run.question : `${MODE_LABEL[run.mode]} · ${run.sourceCount} sources`}</span>
                  </span>
                </span>
                <Badge tone={STATUS[run.status].tone} className="hidden sm:inline-flex">{STATUS[run.status].label}</Badge>
                <span className="hidden w-20 shrink-0 items-center justify-end gap-1 text-right text-xs text-subtle md:flex" title={when(run.createdAt)}>
                  <Clock size={11} aria-hidden /> {timeAgo(Date.parse(run.createdAt))}
                </span>
              </a>
              <IconButton icon={Trash2} label="Delete research" onClick={() => setDel(run)} />
            </motion.li>
          ))}
        </motion.ul>
      )}
      <ConfirmDialog
        open={del !== null}
        onClose={() => setDel(null)}
        onConfirm={() => del && void remove(del)}
        title="Delete this research?"
        description="The report, its sources and its claims are removed for good."
        confirmLabel="Delete research"
        danger
      />
    </>
  );
}
