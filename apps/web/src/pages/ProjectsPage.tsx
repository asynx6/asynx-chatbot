import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, FileText, FolderKanban, LayoutGrid, List, MessageSquare, MoreHorizontal, Plus, Search, Star, Trash2 } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Segmented, Tabs, Textarea } from "@/components/ui/Controls";
import { Dialog, ConfirmDialog } from "@/components/ui/Dialog";
import { DropdownMenu } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import { useWorkspace } from "@/lib/workspace";
import { useChat } from "@/lib/chat";
import { navigate, useRoute, toPublic } from "@/lib/router";
import { formatBytes, timeAgo } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import type { Project } from "@/lib/types";

const HUES = [265, 165, 55, 340, 215, 100];
export function ProjectTile({ p, size = 36 }: { p: Project; size?: number }) {
  const h = HUES[p.color % HUES.length];
  return (
    <span className="flex shrink-0 items-center justify-center rounded-lg" style={{ width: size, height: size, background: `oklch(0.7 0.13 ${h} / 0.16)`, color: `oklch(0.62 0.15 ${h})` }} aria-hidden>
      <FolderKanban size={size * 0.48} strokeWidth={1.75} />
    </span>
  );
}

function ProjectDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Project }) {
  const { addProject, updateProject } = useWorkspace();
  const { toast } = useToast();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const save = () => {
    if (!name.trim()) return;
    if (initial) updateProject(initial.id, { name: name.trim(), description, instructions });
    else {
      const id = addProject({ name: name.trim(), description, instructions });
      navigate(`/projects/${id}`);
    }
    toast({ title: initial ? "Project updated" : "Project created" });
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? "Edit project" : "New project"}
      description="Projects group related chats and files with shared instructions."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={save}>{initial ? "Save changes" : "Create project"}</Button>
        </>
      }
    >
      <form className="space-y-4 pt-1" onSubmit={(e) => (e.preventDefault(), save())}>
        <Field label="Name"><Input data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Launch planning" /></Field>
        <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this project about?" /></Field>
        <Field label="Instructions" hint="Added to the system prompt for every chat in this project."><Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Tone, constraints, definitions…" /></Field>
      </form>
    </Dialog>
  );
}

function ProjectDetail({ id }: { id: string }) {
  const { projects, files, updateProject, removeProject } = useWorkspace();
  const chat = useChat();
  const [tab, setTab] = useState<"chats" | "files" | "instructions">("chats");
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const p = projects.find((x) => x.id === id);
  if (!p)
    return (
      <>
        <PageHeader title="Project not found" />
        <EmptyState icon={FolderKanban} title="This project no longer exists" action={<Button onClick={() => navigate("/projects")}>Back to projects</Button>} />
      </>
    );
  const convs = chat.conversations.filter((c) => c.projectId === p.id).sort((a, b) => b.updatedAt - a.updatedAt);
  const pfiles = files.filter((f) => p.fileIds.includes(f.id));
  const available = files.filter((f) => !p.fileIds.includes(f.id));
  return (
    <>
      <PageHeader
        title={p.name}
        leading={<IconButton icon={ArrowLeft} label="All projects" onClick={() => navigate("/projects")} />}
        actions={
          <>
            <Button variant="primary" icon={Plus} onClick={() => navigate(`/chat?project=${p.id}`)}>New chat</Button>
            <DropdownMenu align="end" items={[{ label: "Edit project", onSelect: () => setEdit(true) }, { label: p.starred ? "Remove star" : "Star project", onSelect: () => updateProject(p.id, { starred: !p.starred }) }, { type: "separator" }, { label: "Delete project", icon: Trash2, danger: true, onSelect: () => setDel(true) }]}>
              <IconButton icon={MoreHorizontal} label="Project options" />
            </DropdownMenu>
          </>
        }
      />
      <PageBody>
        <div className="mb-6 flex items-start gap-4">
          <ProjectTile p={p} size={44} />
          <div className="min-w-0">
            <p className="text-[14px] text-muted">{p.description || "No description"}</p>
            <p className="mt-1 text-xs text-subtle">Updated {timeAgo(p.updatedAt)}</p>
          </div>
        </div>
        <Tabs value={tab} onChange={setTab} options={[{ value: "chats", label: "Chats", count: convs.length }, { value: "files", label: "Files", count: pfiles.length }, { value: "instructions", label: "Instructions" }]} className="mb-5" />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            {tab === "chats" &&
              (convs.length ? (
                <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                  {convs.map((c) => (
                    <li key={c.id}>
                      <a href={toPublic(`/chat/${c.id}`)} className="flex items-center gap-3 px-4 py-3 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-surface-2">
                        <MessageSquare size={15} className="shrink-0 text-subtle" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{c.title}</span>
                        <span className="shrink-0 text-xs text-subtle">{timeAgo(c.updatedAt)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={MessageSquare} title="No chats yet" description="Chats started here inherit this project's instructions." action={<Button variant="primary" icon={Plus} onClick={() => navigate(`/chat?project=${p.id}`)}>Start a chat</Button>} />
              ))}
            {tab === "files" && (
              <div className="space-y-4">
                {pfiles.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                    {pfiles.map((f) => (
                      <li key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                        <FileText size={15} className="shrink-0 text-subtle" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[13px]">{f.name}</span>
                        <span className="text-xs text-subtle">{formatBytes(f.size)}</span>
                        <Button size="sm" variant="ghost" onClick={() => updateProject(p.id, { fileIds: p.fileIds.filter((x) => x !== f.id) })}>Remove</Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={FileText} title="No files attached" description="Attach files from your workspace to keep them with this project." />
                )}
                {available.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-medium text-muted">Add from workspace</p>
                    <div className="flex flex-wrap gap-2">
                      {available.slice(0, 8).map((f) => (
                        <button key={f.id} onClick={() => updateProject(p.id, { fileIds: [...p.fileIds, f.id] })} className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-muted transition-colors hover:border-border-strong hover:text-fg">
                          <Plus size={12} aria-hidden /> {f.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {tab === "instructions" && (
              <div className="space-y-3">
                <Textarea className="min-h-[180px]" value={p.instructions} onChange={(e) => updateProject(p.id, { instructions: e.target.value })} aria-label="Project instructions" placeholder="Add instructions that apply to every chat in this project" />
                <p className="text-xs text-subtle">Saved automatically. Applied to new messages in this project's chats.</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </PageBody>
      {edit && <ProjectDialog open onClose={() => setEdit(false)} initial={p} />}
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={() => (removeProject(p.id), navigate("/projects"))} title="Delete project?" description="Chats stay in your history but are no longer linked to this project." confirmLabel="Delete project" danger />
    </>
  );
}

export function ProjectsPage() {
  const route = useRoute();
  const { projects, updateProject } = useWorkspace();
  const chat = useChat();
  const [q, setQ] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [filter, setFilter] = useState<"all" | "starred">("all");
  const [create, setCreate] = useState(false);

  const list = useMemo(
    () => projects.filter((p) => (filter === "all" || p.starred) && (p.name + p.description).toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || b.updatedAt - a.updatedAt),
    [projects, q, filter],
  );
  if (route.param) return <ProjectDetail id={route.param} />;

  const count = (p: Project) => chat.conversations.filter((c) => c.projectId === p.id).length;

  return (
    <>
      <PageHeader title="Projects" subtitle={`${projects.length} total`} actions={<Button variant="primary" icon={Plus} onClick={() => setCreate(true)}>New project</Button>} />
      <PageBody>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div className="min-w-[200px] flex-1 sm:max-w-xs"><Input icon={Search} placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" /></div>
          <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "starred", label: "Starred" }]} />
          <div className="ml-auto"><Segmented value={view} onChange={setView} iconOnly options={[{ value: "grid", label: "Grid view", icon: LayoutGrid }, { value: "list", label: "List view", icon: List }]} /></div>
        </div>

        {list.length === 0 ? (
          <EmptyState icon={FolderKanban} title={q ? "No matching projects" : "No projects yet"} description="Create a project to group chats, files, and instructions." action={!q && <Button variant="primary" icon={Plus} onClick={() => setCreate(true)}>New project</Button>} />
        ) : view === "grid" ? (
          <motion.div variants={stagger(0.04)} initial="hidden" animate="show" key="grid" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <motion.a key={p.id} variants={fadeUp} whileHover={{ y: -2 }} href={`/projects/${p.id}`} className="group relative flex flex-col rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-border-strong">
                <div className="flex items-start justify-between">
                  <ProjectTile p={p} />
                  <button
                    onClick={(e) => (e.preventDefault(), updateProject(p.id, { starred: !p.starred }))}
                    aria-label={p.starred ? "Unstar project" : "Star project"}
                    className={`rounded p-1 transition-colors ${p.starred ? "text-warning" : "text-subtle opacity-0 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"}`}
                  >
                    <Star size={15} fill={p.starred ? "currentColor" : "none"} aria-hidden />
                  </button>
                </div>
                <h3 className="mt-3 text-[14px] font-semibold tracking-tight">{p.name}</h3>
                <p className="mt-1 line-clamp-2 min-h-[40px] text-[13px] text-muted">{p.description || "No description"}</p>
                <div className="mt-3 flex items-center gap-3 text-xs text-subtle">
                  <span className="flex items-center gap-1"><MessageSquare size={12} aria-hidden /> {count(p)}</span>
                  <span className="flex items-center gap-1"><FileText size={12} aria-hidden /> {p.fileIds.length}</span>
                  <span className="ml-auto">{timeAgo(p.updatedAt)}</span>
                </div>
              </motion.a>
            ))}
          </motion.div>
        ) : (
          <motion.ul variants={stagger(0.03)} initial="hidden" animate="show" key="list" className="divide-y divide-border rounded-xl border border-border bg-surface">
            {list.map((p) => (
              <motion.li key={p.id} variants={fadeUp}>
                <a href={`/projects/${p.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-surface-2">
                  <ProjectTile p={p} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px] font-medium">{p.name}{p.starred && <Star size={12} className="text-warning" fill="currentColor" aria-label="Starred" />}</span>
                    <span className="block truncate text-xs text-muted">{p.description}</span>
                  </span>
                  <Badge className="hidden sm:inline-flex" icon={MessageSquare}>{count(p)}</Badge>
                  <span className="hidden w-20 shrink-0 text-right text-xs text-subtle sm:block">{timeAgo(p.updatedAt)}</span>
                </a>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </PageBody>
      {create && <ProjectDialog open onClose={() => setCreate(false)} />}
    </>
  );
}
