import { useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Blocks, Check, Plus, Search, ShieldCheck, Trash2, Upload } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Segmented, Tabs } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { commands, installLink, installPack, skillError, uninstallPack, uploadSkill, useSkills, type Installed } from "@/lib/skills";
import { iconFor } from "@/lib/icons";
import { fadeUp, stagger } from "@/lib/motion";
import type { Skill } from "@/lib/types";

export function SkillsPage() {
  const { packs, skills, loaded, busy } = useSkills();
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [state, setState] = useState<"all" | "installed" | "available">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [removing, setRemoving] = useState<Skill | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  const cats = useMemo(() => ["All", ...Array.from(new Set(packs.map((s) => s.category)))], [packs]);
  const list = packs.filter((s) => (cat === "All" || s.category === cat) && (state === "all" || (state === "installed") === s.installed) && (s.name + s.description).toLowerCase().includes(q.toLowerCase()));
  const current = packs.find((s) => s.id === openId);
  const inPack = current ? commands(skills).filter((c) => c.pack === current.id) : [];

  const report = async (action: Promise<Installed>) => {
    try {
      const done = await action;
      toast({ title: `${done.name} installed`, description: `${done.skills} skill${done.skills === 1 ? "" : "s"} ready. Type / in a chat to use ${done.skills === 1 ? "it" : "them"}.` });
      setAdding(false);
      setUrl("");
    } catch (error) {
      toast({ title: "Install failed", description: skillError(error), kind: "error" });
    }
  };

  const remove = async (s: Skill) => {
    try {
      await uninstallPack(s.id);
      setOpenId(null);
      toast({ title: `${s.name} uninstalled`, description: "Its files were deleted." });
    } catch (error) {
      toast({ title: "Uninstall failed", description: skillError(error), kind: "error" });
    }
  };

  const action = (s: Skill, size: "sm" | "md" = "sm") =>
    s.installed ? (
      <Button size={size} variant="secondary" loading={busy[s.id]} icon={Trash2} onClick={() => setRemoving(s)}>Uninstall</Button>
    ) : (
      <Button size={size} variant="primary" loading={busy[s.id]} icon={Plus} onClick={() => void report(installPack(s.id))}>{busy[s.id] ? "Installing" : "Install"}</Button>
    );

  return (
    <>
      <PageHeader title="Skills" subtitle={`${packs.filter((s) => s.installed).length} installed`} actions={<Button icon={Plus} onClick={() => setAdding(true)}>Add skill</Button>} />
      <PageBody wide>
        <p className="mb-5 max-w-2xl text-[13px] text-muted">Install downloads a skill's repository to your server; uninstall deletes it. Type / in a chat to use an installed skill, or ask the assistant to install one from a link.</p>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="min-w-[200px] flex-1 sm:max-w-xs"><Input icon={Search} placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search skills" /></div>
          <Segmented value={state} onChange={setState} options={[{ value: "all", label: "All" }, { value: "installed", label: "Installed" }, { value: "available", label: "Available" }]} />
        </div>
        <Tabs value={cat} onChange={setCat} options={cats.map((c) => ({ value: c, label: c }))} className="mb-5" />

        {!loaded ? null : list.length === 0 ? (
          <EmptyState icon={Blocks} title="No skills found" description="Try a different search, or add one from a link." />
        ) : (
          <motion.div key={cat + state} variants={stagger(0.03)} initial="hidden" animate="show" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((s) => {
              const Icon = iconFor(s.icon);
              return (
                <motion.div key={s.id} variants={fadeUp} layout data-pack={s.id}>
                  <div className="group flex h-full w-full flex-col rounded-xl border border-border bg-surface p-4 text-left shadow-xs transition-colors hover:border-border-strong">
                    <button onClick={() => setOpenId(s.id)} aria-label={`${s.name} details`} className="-m-1 flex flex-1 flex-col rounded-md p-1 text-left">
                      <div className="flex items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-active text-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent-text"><Icon size={17} strokeWidth={1.75} aria-hidden /></span>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-[14px] font-semibold tracking-tight">{s.name}</h3>
                          <p className="truncate text-xs text-subtle">{s.category} · {s.version}</p>
                        </div>
                      </div>
                      <p className="mt-3 line-clamp-3 flex-1 text-[13px] text-muted">{s.description}</p>
                    </button>
                    <div className="mt-4 flex items-center justify-between gap-2">
                      {s.installed ? <Badge tone="success" icon={Check}>Installed</Badge> : <span className="truncate text-xs text-subtle">by {s.author}</span>}
                      {action(s)}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </PageBody>

      <Dialog open={!!current} onClose={() => setOpenId(null)} title={current?.name ?? ""} description={current ? `${current.category} · ${current.version} · by ${current.author}` : ""} footer={current && action(current, "md")}>
        {current && (
          <div className="space-y-4 pt-1">
            <p className="text-[13px] leading-relaxed text-muted">{current.details}</p>
            {current.repo && <p className="break-all font-mono text-xs text-subtle">{current.repo}</p>}
            {inPack.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-medium text-muted">Commands ({inPack.length})</h4>
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">{inPack.map((c) => <Badge key={c.name}>/{c.name}</Badge>)}</div>
              </div>
            )}
            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted"><ShieldCheck size={13} aria-hidden /> What it may ask the assistant to do</h4>
              {current.permissions.length ? <div className="flex flex-wrap gap-1.5">{current.permissions.map((p) => <Badge key={p}>{p}</Badge>)}</div> : <p className="text-[13px] text-subtle">A skill is a set of instructions. Install only sources you trust.</p>}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a skill" description="Skills are instructions the assistant follows. Only add sources you trust.">
        <div className="space-y-5 pt-1">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (url.trim()) void report(installLink(url.trim()));
            }}
          >
            <Field label="Repository link" hint="A public repository, or a folder in it: https://github.com/owner/repo/tree/main/skills/name">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo" data-autofocus />
            </Field>
            <Button type="submit" variant="primary" icon={Plus} loading={busy.link} disabled={!url.trim()}>Install from link</Button>
          </form>
          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs font-medium text-muted">Upload your own</p>
            <p className="text-xs text-subtle">A SKILL.md file, or a .zip with one or more skill folders (10 MB at most).</p>
            <Button icon={Upload} loading={busy.upload} onClick={() => fileIn.current?.click()}>Choose file</Button>
            <input
              ref={fileIn}
              type="file"
              accept=".md,.zip,.skill"
              hidden
              aria-label="Skill file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void report(uploadSkill(file));
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </Dialog>

      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && void remove(removing)} title={`Uninstall ${removing?.name ?? "skill"}?`} description="Its folder is deleted from the server. You can install it again." confirmLabel="Uninstall" danger />
    </>
  );
}
