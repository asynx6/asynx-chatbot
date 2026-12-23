import { ArrowUp, Bot, Eye, FileText, MessageSquare, Mic, Paperclip, ShieldCheck, ShieldQuestion, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import type { AgentMode, ApprovalPolicy } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { toBase64 } from "@/lib/files";
import { cn } from "@/utils/cn";
import { IconButton } from "@/components/ui/Button";
import { Segmented, Spinner } from "@/components/ui/Controls";
import { DropdownMenu } from "@/components/ui/Menu";

interface Props {
  conversationId: string | undefined;
  /** Returns the conversation to upload into, creating one when needed. */
  ensureConversation: () => Promise<string>;
  ready: boolean;
  running: boolean;
  error: string | null;
  mode: AgentMode;
  onMode: (mode: AgentMode) => void;
  policy: ApprovalPolicy;
  onPolicy: (policy: ApprovalPolicy) => void;
  modelPicker: ReactNode;
  onSend: (content: string, attachments: string[]) => Promise<void>;
  onStop: () => void;
}

const storage = {
  get: (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } },
  set: (key: string, value: string) => {
    try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* drafts are optional */ }
  },
};

/** Browser speech recognition, where the browser offers it. */
interface Recognition {
  lang: string;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>>; resultIndex: number }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}
const SpeechRecognition = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

export function Composer(props: Props) {
  const { conversationId, ensureConversation, ready, running, error, mode, onMode, policy, onPolicy, modelPicker, onSend, onStop } = props;
  const { t, error: describe, language } = useI18n();
  const draftKey = `asynxchat.draft.${conversationId ?? "new"}`;
  // Keyed by conversation, so a render never shows or sends another conversation's draft or files.
  const [typed, setTyped] = useState({ key: draftKey, value: storage.get(draftKey) });
  const draft = typed.key === draftKey ? typed.value : storage.get(draftKey);
  const [attached, setAttached] = useState<{ owner: string; paths: string[] }>({ owner: "", paths: [] });
  const attachments = attached.owner === conversationId ? attached.paths : [];
  const [failure, setFailure] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setFailure(null);
    return () => recognition.current?.stop();
  }, [draftKey]);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [draft]);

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
    recognition.current?.stop();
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

  const dictate = () => {
    if (listening) return recognition.current?.stop();
    const session = new SpeechRecognition!();
    session.lang = language === "id" ? "id-ID" : "en-US";
    const base = draft ? `${draft} ` : "";
    session.onresult = (event) => write(base + Array.from(event.results, (r) => r[0]!.transcript).join(""));
    session.onend = () => setListening(false);
    recognition.current = session;
    session.start();
    setListening(true);
  };

  const policies = [
    { value: "ask" as const, label: t.chat.policyAsk, icon: ShieldQuestion },
    { value: "auto" as const, label: t.chat.policyAuto, icon: ShieldCheck },
    { value: "readonly" as const, label: t.chat.policyReadonly, icon: Eye },
  ];
  const currentPolicy = policies.find((p) => p.value === policy)!;

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}>
      {(failure || error) && <p role="alert" className="mb-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{failure ?? error}</p>}
      <div className={cn("rounded-xl border bg-surface shadow-md transition-[border-color,box-shadow]",
        dragging ? "border-accent shadow-[var(--ring)]" : "border-border focus-within:border-accent")}>
        {(attachments.length > 0 || uploading) && (
          <ul className="attachments flex flex-wrap gap-2 px-3 pt-3" aria-label={t.chat.attachments}>
            {attachments.map((path) => (
              <li key={path} className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 py-1 pl-2 pr-1 text-xs">
                <FileText size={14} className="text-muted" aria-hidden />
                <span className="max-w-[180px] truncate">{path.split("/").pop()}</span>
                <button type="button" aria-label={t.common.remove} className="rounded p-0.5 text-subtle hover:bg-active hover:text-fg"
                  onClick={() => setAttached((a) => ({ ...a, paths: a.paths.filter((p) => p !== path) }))}><X size={12} /></button>
              </li>
            ))}
            {uploading && <li className="flex items-center gap-1.5 text-xs text-muted"><Spinner size={12} />{t.common.loading}</li>}
          </ul>
        )}
        <textarea ref={area} aria-label={t.chat.placeholder} placeholder={dragging ? t.chat.drop : t.chat.placeholder} value={draft} rows={1}
          onChange={(e) => write(e.target.value)} onPaste={paste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
          }}
          className="block max-h-[220px] min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-6 placeholder:text-subtle focus:outline-none" />
        <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
          <IconButton icon={Paperclip} label={t.chat.attach} side="top" disabled={running} onClick={() => picker.current?.click()} />
          <input ref={picker} type="file" multiple hidden aria-label={t.chat.attach} disabled={running}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void upload(files); }} />
          <Segmented size="sm" value={mode} onChange={onMode} options={[
            { value: "chat", label: t.chat.modeChat, icon: MessageSquare }, { value: "agent", label: t.chat.modeAgent, icon: Bot },
          ]} />
          {mode === "agent" && (
            <DropdownMenu side="top" width={220} items={policies.map((p) => ({ label: p.label, icon: p.icon, checked: p.value === policy, onSelect: () => onPolicy(p.value) }))}>
              <button type="button" aria-label={`${t.chat.policy}: ${currentPolicy.label}`} aria-haspopup="menu"
                className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted hover:bg-hover hover:text-fg">
                <currentPolicy.icon size={15} aria-hidden /><span className="hidden sm:inline">{currentPolicy.label}</span>
              </button>
            </DropdownMenu>
          )}
          <div className="flex-1" />
          {modelPicker}
          {SpeechRecognition && <IconButton icon={Mic} label={listening ? t.chat.stopDictation : t.chat.dictate} side="top" active={listening} onClick={dictate} />}
          <AnimatePresence mode="wait" initial={false}>
            <motion.button key={running ? "stop" : "send"} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }}
              transition={{ duration: 0.1 }} whileTap={{ scale: 0.92 }}
              type={running ? "button" : "submit"} onClick={running ? (e) => { e.preventDefault(); onStop(); } : undefined}
              aria-label={running ? t.chat.stop : t.chat.send} disabled={!running && (!ready || !draft.trim() || uploading)}
              className={cn("ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg disabled:opacity-40", running ? "bg-fg text-bg" : "bg-accent text-accent-fg")}>
              {running ? <Square size={12} fill="currentColor" aria-hidden /> : <ArrowUp size={16} strokeWidth={2.25} aria-hidden />}
            </motion.button>
          </AnimatePresence>
        </div>
      </div>
    </form>
  );
}
