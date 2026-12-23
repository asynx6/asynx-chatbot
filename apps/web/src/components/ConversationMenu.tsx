import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Conversation, Project } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { Dialog } from "./Dialog";

export function ConversationMenu({ conversation, change }: { conversation: Conversation; change: (action: () => Promise<unknown>) => Promise<void> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [projectId, setProjectId] = useState("");
  const [shared, setShared] = useState(false);
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("/api/projects"), enabled: open });
  const url = `/api/conversations/${conversation.id}`;
  const patch = (body: Partial<Conversation>) => change(() => api(url, "PATCH", body));

  return (
    <>
      <details className="menu">
        <summary aria-label={t.chat.conversationMenu}>⋯</summary>
        <div onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}>
          <button type="button" className="ghost" onClick={() => {
            const title = prompt(t.chat.rename, conversation.title)?.trim();
            if (title) void patch({ title });
          }}>{t.chat.rename}</button>
          <button type="button" className="ghost" onClick={() => void patch({ pinned: !conversation.pinned })}>{conversation.pinned ? t.chat.unpin : t.chat.pin}</button>
          <button type="button" className="ghost" onClick={() => {
            setInstructions(conversation.instructions);
            setProjectId(conversation.projectId ?? "");
            setShared(conversation.sharedFiles);
            setOpen(true);
          }}>{t.chat.conversationSettings}</button>
          <button type="button" className="ghost" onClick={() => void patch({ archived: !conversation.archived })}>{conversation.archived ? t.chat.unarchive : t.chat.archive}</button>
          <a className="button ghost" href={`${url}/export?format=md`} download>{t.chat.exportMd}</a>
          <a className="button ghost" href={`${url}/export?format=json`} download>{t.chat.exportJson}</a>
          <button type="button" className="danger" onClick={() => {
            if (confirm(t.chat.confirmDelete)) void change(async () => { await api(url, "DELETE"); await navigate("/"); });
          }}>{t.common.delete}</button>
        </div>
      </details>
      {open && (
        <Dialog title={t.chat.conversationSettings} onClose={() => setOpen(false)}>
          <form className="form" onSubmit={(e) => {
            e.preventDefault();
            void patch({ instructions, projectId: projectId || null, sharedFiles: Boolean(projectId) && shared }).then(() => setOpen(false));
          }}>
            <label>{t.chat.conversationInstructions}<textarea rows={5} maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></label>
            <label>{t.projects.project}
              <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">{t.projects.none}</option>
                {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {projectId && <label className="check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> {t.projects.shareFiles}</label>}
            <button type="submit">{t.common.save}</button>
          </form>
        </Dialog>
      )}
    </>
  );
}
