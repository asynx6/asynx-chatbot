import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Conversation, Project } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

const blank = { name: "", description: "", instructions: "", archived: false };

function ProjectForm({ initial, onSave, onCancel }: { initial: typeof blank; onSave: (value: typeof blank) => Promise<void>; onCancel?: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSave(form).then(() => { if (!onCancel) setForm(blank); });
  };
  return (
    <form className="card form" onSubmit={submit}>
      <h2>{onCancel ? t.projects.edit : t.projects.add}</h2>
      <label>{t.projects.name}<input required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>{t.projects.description}<input maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      <label>{t.projects.instructions}<textarea rows={4} maxLength={8000} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} /></label>
      <div className="row">
        <button type="submit">{t.common.save}</button>
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>{t.common.cancel}</button>}
      </div>
    </form>
  );
}

export function Projects() {
  const { id } = useParams();
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("/api/projects") });
  const conversations = useQuery({ queryKey: ["conversations", ""], queryFn: () => api<Conversation[]>("/api/conversations") });
  const [editing, setEditing] = useState(false);
  const [shared, setShared] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const project = projects.data?.find((p) => p.id === id);

  const attempt = async (action: () => Promise<unknown>) => {
    setFailure(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    } catch (e) {
      setFailure(error(e));
    }
  };
  const alert = (failure || projects.error) && <p className="error" role="alert">{failure ?? error(projects.error)}</p>;

  if (id) {
    if (!project) return <div className="page">{alert}<p className="muted">{projects.isPending ? t.common.loading : t.errors.not_found}</p></div>;
    const own = conversations.data?.filter((c) => c.projectId === project.id);
    return (
      <div className="page">
        <Link to="/projects">← {t.projects.title}</Link>
        <h1>{project.name}{project.archived && <span className="badge">{t.projects.archived}</span>}</h1>
        {project.description && <p className="muted">{project.description}</p>}
        {alert}
        <div className="row">
          <button type="button" onClick={() => void attempt(async () => {
            const created = await api<Conversation>("/api/conversations", "POST", { projectId: project.id, sharedFiles: shared });
            await navigate(`/c/${created.id}`);
          })}>{t.projects.newChat}</button>
          <label className="check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> {t.projects.shareFiles}</label>
        </div>
        <h2>{t.projects.conversations}</h2>
        {own?.length === 0 && <p className="muted">{t.nav.noConversations}</p>}
        <ul className="list">
          {own?.map((c) => <li key={c.id}><Link className="item" to={`/c/${c.id}`}>{c.title || t.nav.untitled}</Link></li>)}
        </ul>
        {editing
          ? <ProjectForm initial={project} onCancel={() => setEditing(false)} onSave={(value) => attempt(async () => {
              await api(`/api/projects/${project.id}`, "PUT", value);
              setEditing(false);
            })} />
          : <div className="row">
              <button type="button" className="ghost" onClick={() => setEditing(true)}>{t.common.edit}</button>
              <button type="button" className="ghost" onClick={() => void attempt(() =>
                api(`/api/projects/${project.id}`, "PUT", { ...project, archived: !project.archived }))}>{project.archived ? t.chat.unarchive : t.chat.archive}</button>
              <button type="button" className="danger" onClick={() => {
                if (confirm(t.projects.confirmDelete)) void attempt(async () => { await api(`/api/projects/${project.id}`, "DELETE"); await navigate("/projects"); });
              }}>{t.common.delete}</button>
            </div>}
      </div>
    );
  }

  return (
    <div className="page">
      <h1>{t.projects.title}</h1>
      {alert}
      {projects.isPending && <p className="muted">{t.common.loading}</p>}
      {projects.data?.length === 0 && <p className="muted">{t.projects.empty}</p>}
      <ul className="list">
        {projects.data?.map((p) => (
          <li key={p.id} className="card">
            <Link to={`/projects/${p.id}`}><strong>{p.name}</strong></Link>
            {p.description && <span className="muted">{p.description}</span>}
            {p.archived && <span className="badge">{t.projects.archived}</span>}
          </li>
        ))}
      </ul>
      <ProjectForm initial={blank} onSave={(value) => attempt(() => api("/api/projects", "POST", value))} />
    </div>
  );
}
