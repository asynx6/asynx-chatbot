import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Blocks, Check, Plus, Search, ShieldCheck } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, Input, Segmented, Tabs } from "@/components/ui/Controls";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useWorkspace } from "@/lib/workspace";
import { iconFor } from "@/lib/icons";
import { fadeUp, stagger } from "@/lib/motion";
import type { Skill } from "@/lib/types";

export function SkillsPage() {
  const { skills, toggleSkill, installing } = useWorkspace();
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [state, setState] = useState<"all" | "installed" | "available">("all");
  const [open, setOpen] = useState<Skill | null>(null);

  const cats = useMemo(() => ["All", ...Array.from(new Set(skills.map((s) => s.category)))], [skills]);
  const list = skills.filter((s) => (cat === "All" || s.category === cat) && (state === "all" || (state === "installed") === s.installed) && (s.name + s.description).toLowerCase().includes(q.toLowerCase()));
  const installedCount = skills.filter((s) => s.installed).length;
  const current = open ? skills.find((s) => s.id === open.id) ?? open : null;

  const toggle = async (s: Skill) => {
    await toggleSkill(s.id);
    toast({ title: s.installed ? `${s.name} removed` : `${s.name} installed`, description: s.installed ? "The skill is no longer available to chats and agents." : "Now available to chats and agents." });
  };

  const InstallBtn = ({ s, size = "sm" }: { s: Skill; size?: "sm" | "md" }) => (
    <Button size={size} variant={s.installed ? "secondary" : "primary"} loading={installing[s.id]} icon={s.installed ? Check : Plus} onClick={(e) => (e.preventDefault(), e.stopPropagation(), toggle(s))}>
      {installing[s.id] ? (s.installed ? "Removing" : "Installing") : s.installed ? "Installed" : "Install"}
    </Button>
  );

  return (
    <>
      <PageHeader title="Skills" subtitle={`${installedCount} installed`} />
      <PageBody wide>
        <p className="mb-5 max-w-2xl text-[13px] text-muted">Skills extend what chats and agents can do. Installed skills are listed in the model's instructions so it knows what is available.</p>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="min-w-[200px] flex-1 sm:max-w-xs"><Input icon={Search} placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search skills" /></div>
          <Segmented value={state} onChange={setState} options={[{ value: "all", label: "All" }, { value: "installed", label: "Installed" }, { value: "available", label: "Available" }]} />
        </div>
        <Tabs value={cat} onChange={setCat} options={cats.map((c) => ({ value: c, label: c }))} className="mb-5" />

        {list.length === 0 ? (
          <EmptyState icon={Blocks} title="No skills found" description="Try a different search or category." />
        ) : (
          <motion.div key={cat + state} variants={stagger(0.03)} initial="hidden" animate="show" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((s) => {
              const Icon = iconFor(s.icon);
              return (
                <motion.div key={s.id} variants={fadeUp} layout>
                  <div className="group flex h-full w-full flex-col rounded-xl border border-border bg-surface p-4 text-left shadow-xs transition-colors hover:border-border-strong">
                    <button onClick={() => setOpen(s)} aria-label={`${s.name} details`} className="-m-1 flex flex-1 flex-col rounded-md p-1 text-left">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-active text-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent-text"><Icon size={17} strokeWidth={1.75} aria-hidden /></span>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[14px] font-semibold tracking-tight">{s.name}</h3>
                        <p className="text-xs text-subtle">{s.category} · v{s.version}</p>
                      </div>
                    </div>
                    <p className="mt-3 flex-1 text-[13px] text-muted">{s.description}</p>
                    </button>
                    <div className="mt-4 flex items-center justify-between">
                      {s.installed ? <Badge tone="success" icon={Check}>Active</Badge> : <span className="text-xs text-subtle">by {s.author}</span>}
                      <InstallBtn s={s} />
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </PageBody>

      <Dialog open={!!current} onClose={() => setOpen(null)} title={current?.name ?? ""} description={current ? `${current.category} · v${current.version} · by ${current.author}` : ""} size="md" footer={current && <InstallBtn s={current} size="md" />}>
        {current && (
          <AnimatePresence mode="wait">
            <motion.div key={current.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4 pt-1">
              <p className="text-[13px] leading-relaxed text-muted">{current.details}</p>
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted"><ShieldCheck size={13} aria-hidden /> Permissions requested</h4>
                {current.permissions.length ? <div className="flex flex-wrap gap-1.5">{current.permissions.map((p) => <Badge key={p}>{p}</Badge>)}</div> : <p className="text-[13px] text-subtle">No special permissions.</p>}
              </div>
            </motion.div>
          </AnimatePresence>
        )}
      </Dialog>
    </>
  );
}
