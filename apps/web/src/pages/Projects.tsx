import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, FolderKanban, MessageSquare, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Conversation, Project } from "../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Spinner, Switch, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";

function ProjectDialog({ initial, onClose, onSave }: { initial?: Project; onClose: () => void; onSave: (value: Partial<Project>) => Promise<boolean> }) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const save = async () => {
    if (name.trim() && await onSave({ name, description, instructions, archived: initial?.archived ?? false })) onClose();
  };
  return (
    <Dialog open onClose={onClose} title={initial ? t.projects.edit : t.projects.add} size="lg" footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>{t.common.save}</Button>
      </>
    }>
      <form className="space-y-4 pt-1" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={t.projects.name}><Input data-autofocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t.projects.description}><Input maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={t.projects.instructions}><Textarea maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
      </form>
    </Dialog>
  );
}

export function Projects() {
  const { id } = useParams();
  const { t, error, language } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("/api/projects") });
  const conversations = useQuery({ queryKey: ["conversations", "", false], queryFn: () => api<Conversation[]>("/api/conversations?q=&archived=false") });
  const [dialog, setDialog] = useState<"new" | "edit" | "delete" | null>(null);
  const [shared, setShared] = useState(true);
  const [search, setSearch] = useState("");
  const project = projects.data?.find((p) => p.id === id);
  const own = (projectId: string) => conversations.data?.filter((c) => c.projectId === projectId) ?? [];

  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      return true;
    } catch (e) {
      toast({ title: error(e), kind: "error" });
      return false;
    }
  };

  if (id) {
    if (!project) {
      return <><PageHeader title={t.projects.title} /><PageBody>{projects.isPending ? <Spinner /> : <EmptyState icon={FolderKanban} title={t.errors.not_found} />}</PageBody></>;
    }
    const newChat = () => void attempt(async () => {
      const created = await api<Conversation>("/api/conversations", "POST", { projectId: project.id, sharedFiles: shared });
      await navigate(`/c/${created.id}`);
    });
    return (
      <>
        <PageHeader title={project.name} leading={<IconButton icon={ArrowLeft} label={t.projects.title} onClick={() => void navigate("/projects")} />}
          actions={<>
            <IconButton icon={Pencil} label={t.common.edit} onClick={() => setDialog("edit")} />
            <IconButton icon={project.archived ? ArchiveRestore : Archive} label={project.archived ? t.chat.unarchive : t.chat.archive}
              onClick={() => void attempt(() => api(`/api/projects/${project.id}`, "PUT", { ...project, archived: !project.archived }))} />
            <IconButton icon={Trash2} label={t.common.delete} onClick={() => setDialog("delete")} />
          </>} />
        <PageBody>
          {project.archived && <Badge tone="warning" className="mb-3">{t.projects.archived}</Badge>}
          {project.description && <p className="mb-4 text-[14px] text-muted">{project.description}</p>}
          {project.instructions && <p className="mb-5 whitespace-pre-wrap rounded-lg border border-border bg-surface-2 p-3 text-[13px] text-muted">{project.instructions}</p>}
          <div className="mb-6 flex flex-wrap items-center gap-4">
            <Button variant="primary" icon={Plus} onClick={newChat}>{t.projects.newChat}</Button>
            <span className="flex items-center gap-2 text-[13px] text-muted"><Switch label={t.projects.shareFiles} checked={shared} onChange={setShared} />{t.projects.shareFiles}</span>
          </div>
          <h2 className="mb-2 text-[13px] font-semibold">{t.projects.conversations}</h2>
          {own(project.id).length === 0 ? <EmptyState icon={MessageSquare} title={t.nav.noConversations} className="py-10" /> : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
              {own(project.id).map((c) => (
                <li key={c.id}>
                  <Link to={`/c/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <MessageSquare size={15} className="shrink-0 text-subtle" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{c.title || t.nav.untitled}</span>
                    <span className="shrink-0 text-xs text-subtle">{timeAgo(c.updatedAt, language)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PageBody>
        {dialog === "edit" && <ProjectDialog initial={project} onClose={() => setDialog(null)} onSave={(value) => attempt(() => api(`/api/projects/${project.id}`, "PUT", value))} />}
        <ConfirmDialog open={dialog === "delete"} onClose={() => setDialog(null)} danger title={t.common.delete} description={t.projects.confirmDelete} confirmLabel={t.common.delete}
          onConfirm={() => void attempt(async () => { await api(`/api/projects/${project.id}`, "DELETE"); await navigate("/projects"); })} />
      </>
    );
  }

  const list = projects.data?.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <PageHeader title={t.projects.title} actions={<Button variant="primary" icon={Plus} onClick={() => setDialog("new")}>{t.projects.add}</Button>} />
      <PageBody>
        {projects.error && <p className="text-danger">{error(projects.error)}</p>}
        {projects.isPending && <Spinner />}
        {Boolean(projects.data?.length) && <div className="mb-5 max-w-xs"><Input icon={Search} aria-label={t.common.search} placeholder={t.common.search} value={search} onChange={(e) => setSearch(e.target.value)} /></div>}
        {list?.length === 0 && <EmptyState icon={FolderKanban} title={t.projects.empty} />}
        <motion.div variants={stagger(0.04)} initial="hidden" animate="show" key={list?.length} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list?.map((p) => (
            <motion.div key={p.id} variants={fadeUp}>
              <Link to={`/projects/${p.id}`} aria-label={p.name} className="flex h-full flex-col rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-border-strong">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent-text"><FolderKanban size={17} aria-hidden /></span>
                <h2 className="mt-3 text-[14px] font-semibold tracking-tight">{p.name}</h2>
                <p className="mt-1 line-clamp-2 min-h-[40px] text-[13px] text-muted">{p.description}</p>
                <div className="mt-3 flex items-center gap-2 text-xs text-subtle">
                  <MessageSquare size={12} aria-hidden /> {own(p.id).length}
                  {p.archived && <Badge>{t.projects.archived}</Badge>}
                  <span className="ml-auto">{timeAgo(p.updatedAt, language)}</span>
                </div>
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </PageBody>
      {dialog === "new" && <ProjectDialog onClose={() => setDialog(null)} onSave={(value) => attempt(() => api("/api/projects", "POST", value))} />}
    </>
  );
}
