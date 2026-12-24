import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, BookMarked, Bot, Check, ChevronDown, FileText, ImagePlus, ListChecks, MessageSquare, Mic, Paperclip, Square, X } from "lucide-react";
import { cn } from "@/utils/cn";
import { listModels, useSettings } from "@/lib/settings";
import type { AttachmentMeta, Mode } from "@/lib/types";
import { DropdownMenu } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/Button";
import { Kbd, Progress } from "@/components/ui/Controls";
import { formatBytes } from "@/lib/format";
import { uid } from "@/lib/workspace";
import { springSoft } from "@/lib/motion";
import { navigate } from "@/lib/router";
import { api, toBase64 } from "@/lib/api";
import { commands, installPack, score, skillError, splitSkills, useSkills } from "@/lib/skills";
import { useToast } from "@/components/ui/Toast";
import { SkillText } from "./SkillText";

interface Pending extends AttachmentMeta {
  progress: number;
}

interface Props {
  onSend: (text: string, attachments: AttachmentMeta[]) => void;
  onStop: () => void;
  running: boolean;
  placeholder?: string;
  /** Research reports attached to this conversation; missing means the run was deleted. */
  research?: { id: string; label: string; missing?: boolean }[];
  /** Finished research that can be attached from the menu. */
  researchOptions?: { id: string; label: string }[];
  onAttachResearch?: (id: string) => void;
  onDetachResearch?: (id: string) => void;
}

const MODES: { value: Mode; label: string; description: string; icon: typeof Bot }[] = [
  { value: "ask", label: "Ask", description: "Answer directly", icon: MessageSquare },
  { value: "agent", label: "Agent", description: "Use tools to complete tasks", icon: Bot },
  { value: "plan", label: "Plan", description: "Outline steps without executing", icon: ListChecks },
];

type SR = { new (): { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null } };
const SpeechCtor: SR | undefined = typeof window !== "undefined" ? ((window as unknown as { SpeechRecognition?: SR; webkitSpeechRecognition?: SR }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: SR }).webkitSpeechRecognition) : undefined;

export function Composer({ onSend, onStop, running, placeholder = "Message Autonix", research = [], researchOptions = [], onAttachResearch, onDetachResearch }: Props) {
  const { settings, update } = useSettings();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const [listening, setListening] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const recRef = useRef<InstanceType<SR> | null>(null);

  const models = useMemo(() => listModels(settings.providers), [settings.providers]);
  const model = models.find((m) => m.value === settings.model) ?? models[0];
  const mode = MODES.find((m) => m.value === settings.mode) ?? MODES[0];
  const uploading = files.some((f) => f.progress < 100);
  const canSend = (text.trim().length > 0 || files.length > 0) && !uploading;

  /* "/" opens a list of skills, filtered by what follows it. */
  const { skills, packs, busy } = useSkills();
  const { toast } = useToast();
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const slash = /(?:^|\s)\/([\w./:-]*)$/.exec(text.slice(0, caret));
  const query = slash?.[1] ?? "";
  const matches = useMemo(() => {
    if (!slash) return [];
    const installed = commands(skills).map((c) => ({ ...c, install: "", score: score(query, c.name, c.description) }));
    // Packs that are not installed yet are offered too, so they can be found by name.
    const offered = packs.filter((p) => !p.installed).map((p) => ({ name: p.id, pack: p.name, description: p.description, install: p.id, score: score(query, p.id) - 500 }));
    return [...installed.filter((c) => c.score > 0), ...offered.filter((c) => c.score > -500)]
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 50);
  }, [slash, query, skills, packs]);
  const menu = !!slash && dismissed !== `${slash.index}` && matches.length > 0;
  const active = Math.min(picked, matches.length - 1);
  const highlighted = splitSkills(text, skills).some((p) => p.skill);

  useEffect(() => setPicked(0), [query]);
  useEffect(() => {
    if (!slash) setDismissed(null);
  }, [slash]);
  useEffect(() => {
    document.getElementById(`skill-option-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, menu]);

  const choose = (item: (typeof matches)[number]) => {
    if (item.install) {
      void installPack(item.install).then(
        (done) => toast({ title: `${done.name} installed`, description: "Type / to use it." }),
        (error) => toast({ title: "Install failed", description: skillError(error), kind: "error" }),
      );
      return;
    }
    const start = caret - query.length - 1;
    const rest = text.slice(caret).replace(/^\s/, "");
    setText(`${text.slice(0, start)}/${item.name} ${rest}`);
    const at = start + item.name.length + 2;
    setCaret(at);
    window.requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(at, at);
    });
  };

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [text]);

  useEffect(() => {
    const on = () => ta.current?.focus();
    window.addEventListener("asynx:focus-composer", on);
    on();
    return () => window.removeEventListener("asynx:focus-composer", on);
  }, []);

  const addFiles = useCallback((list: FileList | File[], kind: "image" | "file") => {
    Array.from(list).forEach((f) => {
      const id = uid("att");
      const isImg = f.type.startsWith("image/");
      const meta: Pending = { id, name: f.name, size: f.size, kind: isImg ? "image" : kind === "image" ? "image" : "file", previewUrl: isImg ? URL.createObjectURL(f) : undefined, progress: 0 };
      setFiles((l) => [...l, meta]);
      const readable = !isImg && (f.type.startsWith("text/") || /\.(md|json|csv|js|jsx|ts|tsx|py|css|html|yml|yaml|xml|sql|sh|log|txt)$/i.test(f.name));
      // Large text files are cut off; PDF and Office files are converted to text on the server.
      const textP = readable ? f.slice(0, 120_000).text()
        : /\.(pdf|docx|pptx|xlsx|zip)$/i.test(f.name) && f.size <= 5_000_000
          ? toBase64(f).then((data) => api<{ text: string }>("/api/extract", "POST", { name: f.name, data })).then((r) => r.text.slice(0, 120_000), () => undefined)
          : Promise.resolve(undefined);
      let p = 0;
      const iv = window.setInterval(() => {
        p = Math.min(92, p + 10 + Math.random() * 15);
        setFiles((l) => l.map((x) => (x.id === id ? { ...x, progress: p } : x)));
      }, 90);
      textP.then((t) =>
        window.setTimeout(() => {
          window.clearInterval(iv);
          setFiles((l) => l.map((x) => (x.id === id ? { ...x, progress: 100, text: t } : x)));
        }, 700),
      );
    });
  }, []);

  const submit = () => {
    if (!canSend || running) return;
    onSend(text.trim(), files.map(({ progress: _p, ...a }) => a));
    setText("");
    setFiles([]);
  };

  const toggleMic = () => {
    if (!SpeechCtor) return;
    if (listening) return recRef.current?.stop();
    const r = new SpeechCtor();
    r.lang = navigator.language || "en-US";
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => {
      const t = Array.from(e.results as unknown as ArrayLike<ArrayLike<{ transcript: string }>>).map((x) => x[0].transcript).join(" ");
      setText((s) => (s ? s + " " : "") + t);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recRef.current = r;
    r.start();
    setListening(true);
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menu) {
      const item = matches[active]!;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        return setPicked((active + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return setDismissed(`${slash!.index}`);
      }
      // A name typed in full is sent by Enter rather than completed.
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && (item.install !== "" || item.name !== query))) {
        e.preventDefault();
        return choose(item);
      }
    }
    if (e.key !== "Enter") return;
    const send = settings.sendWithEnter ? !e.shiftKey : e.ctrlKey || e.metaKey;
    if (send) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="relative w-full">
      {menu && (
        <ul id="skill-menu" role="listbox" aria-label="Skills" className="absolute bottom-full left-0 z-40 mb-2 max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg">
          {matches.map((item, i) => (
            <li
              key={`${item.install ? "+" : ""}${item.name}`}
              id={`skill-option-${i}`}
              role="option"
              aria-selected={i === active}
              // Keeps the text box focused.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setPicked(i)}
              onClick={() => choose(item)}
              className={cn("flex cursor-pointer items-baseline gap-3 rounded-md px-2.5 py-1.5", i === active && "bg-hover")}
            >
              <span className={cn("shrink-0 font-mono text-[13px] font-medium", item.install ? "text-muted" : "text-[var(--skill)]")}>/{item.name}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-subtle">{item.description}</span>
              {item.install && <span className="shrink-0 text-2xs font-medium text-muted">{busy[item.install] ? "Installing…" : "Click to install"}</span>}
            </li>
          ))}
        </ul>
      )}
      <motion.div
        layout
        transition={springSoft}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files, "file");
        }}
        className={cn(
          "rounded-xl border bg-surface shadow-md transition-[border-color,box-shadow] duration-150",
          drag ? "border-accent shadow-[var(--ring)]" : "border-border focus-within:border-accent focus-within:shadow-[var(--ring),var(--shadow-md)]",
        )}
      >
        <AnimatePresence initial={false}>
          {files.length > 0 && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
              <div className="scroll-hide flex gap-2 overflow-x-auto px-3 pt-3">
                <AnimatePresence initial={false}>
                  {files.map((f) => (
                    <motion.div key={f.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="relative flex shrink-0 items-center gap-2 overflow-hidden rounded-lg border border-border bg-surface-2 p-1.5 pr-7">
                      {f.previewUrl ? <img src={f.previewUrl} alt="" className="h-9 w-9 rounded-md object-cover" /> : <span className="flex h-9 w-9 items-center justify-center rounded-md bg-active text-muted"><FileText size={16} aria-hidden /></span>}
                      <span className="min-w-0 max-w-[150px]">
                        <span className="block truncate text-xs font-medium">{f.name}</span>
                        <span className="block text-2xs text-subtle">{f.progress < 100 ? "Uploading…" : formatBytes(f.size)}</span>
                      </span>
                      <button onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name}`} className="absolute right-1 top-1 rounded p-0.5 text-subtle hover:bg-active hover:text-fg">
                        <X size={12} />
                      </button>
                      {f.progress < 100 && <Progress value={f.progress} className="absolute inset-x-0 bottom-0 h-0.5 rounded-none" />}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {research.length > 0 && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
              <div className="scroll-hide flex gap-2 overflow-x-auto px-3 pt-3">
                {research.map((r) => (
                  <div key={r.id} className="relative flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface-2 p-1.5 pr-7">
                    <span className="flex h-9 w-9 items-center justify-center rounded-md bg-active text-muted"><BookMarked size={16} aria-hidden /></span>
                    <span className="min-w-0 max-w-[180px]">
                      <span className={cn("block truncate text-xs font-medium", r.missing && "text-subtle line-through")}>{r.label}</span>
                      <span className="block text-2xs text-subtle">{r.missing ? "Research deleted" : "Research attached"}</span>
                    </span>
                    <button onClick={() => onDetachResearch?.(r.id)} aria-label={`Remove research ${r.label}`} className="absolute right-1 top-1 rounded p-0.5 text-subtle hover:bg-active hover:text-fg">
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative">
          {highlighted && (
            // A textarea cannot colour single words, so a copy of the text is drawn behind it.
            <div ref={mirror} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words px-4 pb-1 pt-3.5 text-[15px] leading-6 text-fg">
              <SkillText text={text} />{"\u200b"}
            </div>
          )}
          <textarea
            ref={ta}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onScroll={(e) => {
              if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onKeyDown={onKey}
            rows={1}
            placeholder={drag ? "Drop files to attach" : placeholder}
            aria-label="Message"
            aria-expanded={menu}
            aria-controls={menu ? "skill-menu" : undefined}
            aria-activedescendant={menu ? `skill-option-${active}` : undefined}
            className={cn("relative block max-h-[220px] min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-6 placeholder:text-subtle focus:outline-none", highlighted ? "text-transparent caret-[var(--fg)]" : "text-fg")}
          />
        </div>

        <div className="flex items-center gap-1 px-2 pb-2">
          <DropdownMenu
            side="top"
            width={208}
            items={[
              { label: "Upload image", icon: ImagePlus, onSelect: () => imgIn.current?.click() },
              { label: "Upload file", icon: FileText, onSelect: () => fileIn.current?.click() },
              ...(researchOptions.length
                ? [{ type: "separator" as const }, { type: "label" as const, label: "Research" },
                   ...researchOptions.slice(0, 8).map((r) => ({ label: r.label, icon: BookMarked, description: "Attach this report to the chat", onSelect: () => onAttachResearch?.(r.id) }))]
                : []),
            ]}
          >
            <IconButton icon={Paperclip} label="Attach" side="top" aria-haspopup="menu" />
          </DropdownMenu>
          <input ref={imgIn} type="file" accept="image/*" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files, "image"), (e.target.value = ""))} />
          <input ref={fileIn} type="file" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files, "file"), (e.target.value = ""))} />

          <DropdownMenu
            side="top"
            width={248}
            items={[{ type: "label", label: "Mode" }, ...MODES.map((m) => ({ label: m.label, description: m.description, icon: m.icon, checked: m.value === settings.mode, onSelect: () => update({ mode: m.value }) }))]}
          >
            <button aria-label={`Mode: ${mode.label}`} aria-haspopup="menu" className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg">
              <mode.icon size={16} strokeWidth={1.75} aria-hidden />
              <span className="hidden sm:inline">{mode.label}</span>
            </button>
          </DropdownMenu>

          <div className="flex-1" />

          <DropdownMenu
            side="top"
            align="end"
            width={264}
            items={[
              { type: "label", label: "Model" },
              ...models.map((m) => ({ label: m.label, description: m.provider.name, checked: m.value === (model?.value ?? ""), onSelect: () => update({ model: m.value }) })),
              { type: "separator" },
              { label: "Manage providers", onSelect: () => navigate("/settings/models") },
            ]}
          >
            <button aria-label="Select model" aria-haspopup="menu" className="flex h-8 max-w-[150px] items-center gap-1 rounded-md px-2 text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg sm:max-w-[200px]">
              <span className="truncate">{model?.label ?? "No model"}</span>
              <ChevronDown size={14} className="shrink-0" aria-hidden />
            </button>
          </DropdownMenu>

          {SpeechCtor && <IconButton icon={Mic} label={listening ? "Stop dictation" : "Dictate"} side="top" active={listening} className={listening ? "text-danger" : ""} onClick={toggleMic} />}

          <AnimatePresence mode="wait" initial={false}>
            {running ? (
              <motion.button
                key="stop"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                transition={{ duration: 0.12 }}
                whileTap={{ scale: 0.92 }}
                onClick={onStop}
                aria-label="Stop generating"
                className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-fg text-bg"
              >
                <Square size={12} fill="currentColor" aria-hidden />
              </motion.button>
            ) : (
              <motion.button
                key="send"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                transition={{ duration: 0.12 }}
                whileTap={canSend ? { scale: 0.92 } : undefined}
                onClick={submit}
                disabled={!canSend}
                aria-label="Send message"
                className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:bg-active disabled:text-subtle"
              >
                {uploading ? <Check size={16} className="opacity-0" aria-hidden /> : <ArrowUp size={17} strokeWidth={2.25} aria-hidden />}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      <div className="mt-2 flex items-center justify-between gap-3 px-1 text-2xs text-subtle">
        <span className="hidden items-center gap-1.5 sm:flex">
          <Kbd>{settings.sendWithEnter ? "Enter" : "Ctrl+Enter"}</Kbd> to send <span aria-hidden>·</span> <Kbd>Shift+Enter</Kbd> {settings.sendWithEnter ? "for new line" : ""}
        </span>
        <span className="min-w-0 flex-1 truncate text-center sm:text-right">
          {!model ? (
            <>
              No model connected.{" "}
              <button onClick={() => navigate("/settings/models")} className="font-medium text-muted underline underline-offset-2 hover:text-fg">
                Connect a model
              </button>
            </>
          ) : (
            "AI can make mistakes. Verify important information."
          )}
        </span>
      </div>
    </div>
  );
}
