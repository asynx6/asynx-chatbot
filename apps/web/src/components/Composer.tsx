import { useEffect, useState, type ClipboardEvent } from "react";
import { Icon } from "./Icon";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { toBase64 } from "../lib/files";

interface Props {
  conversationId: string | undefined;
  /** Returns the conversation to upload into, creating one when needed. */
  ensureConversation: () => Promise<string>;
  ready: boolean;
  running: boolean;
  error: string | null;
  onSend: (content: string, attachments: string[]) => Promise<void>;
  onStop: () => void;
}

const storage = {
  get: (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } },
  set: (key: string, value: string) => {
    try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* drafts are optional */ }
  },
};

export function Composer({ conversationId, ensureConversation, ready, running, error, onSend, onStop }: Props) {
  const { t, error: describe } = useI18n();
  const draftKey = `asynxchat.draft.${conversationId ?? "new"}`;
  // Keyed by conversation, so a render never shows or sends another conversation's draft or files.
  const [typed, setTyped] = useState({ key: draftKey, value: storage.get(draftKey) });
  const draft = typed.key === draftKey ? typed.value : storage.get(draftKey);
  const [attached, setAttached] = useState<{ owner: string; paths: string[] }>({ owner: "", paths: [] });
  const attachments = attached.owner === conversationId ? attached.paths : [];
  const [failure, setFailure] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => setFailure(null), [draftKey]);

  const write = (value: string) => {
    setTyped({ key: draftKey, value });
    storage.set(draftKey, value);
  };

  const upload = async (files: File[]) => {
    if (!files.length || running) return;
    setFailure(null);
    setUploading(true);
    try {
      const target = await ensureConversation();
      for (const [index, file] of files.slice(0, 8).entries()) {
        const path = `attachments/${Date.now().toString(36)}-${index}-${file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-100)}`;
        await api(`/api/conversations/${target}/file`, "PUT", { path, content: await toBase64(file), encoding: "base64" });
        setAttached((a) => ({ owner: target, paths: [...(a.owner === target ? a.paths : []), path].slice(0, 8) }));
      }
    } catch (e) {
      setFailure(describe(e));
    }
    setUploading(false);
  };

  const submit = async () => {
    const content = draft.trim();
    if (!content || !ready || uploading) return;
    const files = attachments;
    write("");
    setAttached({ owner: "", paths: [] });
    await onSend(content, files);
  };

  const paste = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files];
    if (!files.length) return;
    event.preventDefault();
    void upload(files);
  };

  return (
    <form className="composer column" onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}>
      {(failure || error) && <p className="error" role="alert">{failure ?? error}</p>}
      {(attachments.length > 0 || uploading) && (
        <ul className="chips" aria-label={t.chat.attachments}>
          {attachments.map((path) => (
            <li key={path}>
              <span className="truncate">{path.split("/").pop()}</span>
              <button type="button" className="ghost small" aria-label={t.common.delete} onClick={() =>
                setAttached((a) => ({ ...a, paths: a.paths.filter((p) => p !== path) }))}>✕</button>
            </li>
          ))}
          {uploading && <li className="muted pulse">{t.common.loading}</li>}
        </ul>
      )}
      <div className={`composer-box ${dragging ? "dragging" : ""}`}>
        <label className="button ghost" title={t.chat.attach}>
          <Icon name="attach" />
          <input type="file" multiple hidden aria-label={t.chat.attach} disabled={running}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void upload(files); }} />
        </label>
        <textarea aria-label={t.chat.placeholder} placeholder={t.chat.placeholder} value={draft} rows={2}
          onChange={(e) => write(e.target.value)} onPaste={paste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
          }} />
        {running
          ? <button type="button" className="danger" onClick={onStop}>{t.chat.stop}</button>
          : <button type="submit" disabled={!ready || !draft.trim() || uploading}>{t.chat.send}</button>}
      </div>
    </form>
  );
}
