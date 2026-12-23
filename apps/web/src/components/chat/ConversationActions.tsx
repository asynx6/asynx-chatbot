import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Download, Pencil, Pin, PinOff, SlidersHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMatch, useNavigate } from "react-router";
import type { Conversation, Project } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { downloadUrl } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import type { MenuItem } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";

function SettingsDialog({ conversation, onClose, patch }: {
  conversation: Conversation; onClose: () => void; patch: (body: Partial<Conversation>) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [instructions, setInstructions] = useState(conversation.instructions);
  const [projectId, setProjectId] = useState(conversation.projectId ?? "");
  const [shared, setShared] = useState(conversation.sharedFiles);
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("/api/projects") });
  const save = async () => {
    if (await patch({ instructions, projectId: projectId || null, sharedFiles: Boolean(projectId) && shared })) onClose();
  };
  return (
    <Dialog open onClose={onClose} title={t.chat.conversationSettings} size="lg" footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" onClick={() => void save()}>{t.common.save}</Button>
      </>
    }>
      <div className="space-y-4 pt-1">
        <Field label={t.chat.conversationInstructions}>
          <Textarea data-autofocus maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </Field>
        <Field label={t.projects.project}>
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{t.projects.none}</option>
            {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        {projectId && (
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span>{t.projects.shareFiles}</span>
            <Switch label={t.projects.shareFiles} checked={shared} onChange={setShared} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Menu entries for one conversation, plus the dialogs they open. */
export function useConversationActions(conversation: Conversation | undefined) {
  const { t, error } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openId = useMatch("/c/:id")?.params.id;
  const [dialog, setDialog] = useState<"rename" | "settings" | "delete" | null>(null);
  const [title, setTitle] = useState("");
  if (!conversation) return { items: [] as MenuItem[], dialogs: null };

  const url = `/api/conversations/${conversation.id}`;
  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      return true;
    } catch (e) {
      toast({ title: error(e), kind: "error" });
      return false;
    }
  };
  const patch = (body: Partial<Conversation>) => attempt(() => api(url, "PATCH", body));
  const remove = () => void attempt(async () => {
    await api(url, "DELETE");
    if (openId === conversation.id) await navigate("/");
  });
  const close = () => setDialog(null);
  const rename = () => {
    if (title.trim()) void patch({ title: title.trim() }).then((ok) => ok && close());
  };

  const items: MenuItem[] = [
    { label: t.chat.rename, icon: Pencil, onSelect: () => { setTitle(conversation.title); setDialog("rename"); } },
    { label: conversation.pinned ? t.chat.unpin : t.chat.pin, icon: conversation.pinned ? PinOff : Pin, onSelect: () => void patch({ pinned: !conversation.pinned }) },
    { label: t.chat.conversationSettings, icon: SlidersHorizontal, onSelect: () => setDialog("settings") },
    { label: conversation.archived ? t.chat.unarchive : t.chat.archive, icon: conversation.archived ? ArchiveRestore : Archive, onSelect: () => void patch({ archived: !conversation.archived }) },
    { type: "separator" },
    { label: t.chat.exportMd, icon: Download, onSelect: () => downloadUrl(`${url}/export?format=md`) },
    { label: t.chat.exportJson, icon: Download, onSelect: () => downloadUrl(`${url}/export?format=json`) },
    { type: "separator" },
    { label: t.common.delete, icon: Trash2, danger: true, onSelect: () => setDialog("delete") },
  ];

  const dialogs = (
    <>
      {dialog === "rename" && (
        <Dialog open onClose={close} title={t.chat.rename} size="sm" footer={
          <>
            <Button variant="ghost" onClick={close}>{t.common.cancel}</Button>
            <Button variant="primary" disabled={!title.trim()} onClick={rename}>{t.common.save}</Button>
          </>
        }>
          <form className="pt-1" onSubmit={(e) => { e.preventDefault(); rename(); }}>
            <Input data-autofocus aria-label={t.chat.rename} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
          </form>
        </Dialog>
      )}
      {dialog === "settings" && <SettingsDialog conversation={conversation} onClose={close} patch={patch} />}
      <ConfirmDialog open={dialog === "delete"} onClose={close} onConfirm={remove} title={t.common.delete}
        description={t.chat.confirmDelete} confirmLabel={t.common.delete} danger />
    </>
  );
  return { items, dialogs };
}
