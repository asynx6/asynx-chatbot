import { BrandMark } from "@/components/Brand";
import { memo, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Check, Copy, FileText, Globe, Pencil, RefreshCw, Settings, SquareSlash, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/utils/cn";
import type { Message } from "@/lib/types";
import { clock } from "@/lib/format";
import { useCopy } from "@/lib/hooks";
import { Markdown } from "./Markdown";
import { SentFiles } from "./SentFiles";
import { SkillText } from "./SkillText";
import { PhaseIndicator, StepCard } from "./Activity";
import { legacyParts } from "@/lib/parts";
import { IconButton, Button } from "@/components/ui/Button";
import { ease } from "@/lib/motion";
import { navigate } from "@/lib/router";

interface Props {
  m: Message;
  isLast: boolean;
  busy: boolean;
  onRegenerate: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onFeedback: (id: string, fb: "up" | "down") => void;
}

const actionRow = "mt-1.5 flex items-center gap-0.5 transition-opacity duration-150";

function UserMessage({ m, busy, onEdit }: Pick<Props, "m" | "busy" | "onEdit">) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(m.content);
  const { copied, copy } = useCopy();
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing && ta.current) {
      ta.current.style.height = "auto";
      ta.current.style.height = ta.current.scrollHeight + "px";
      ta.current.focus();
    }
  }, [editing, val]);

  if (editing)
    return (
      <div className="w-full rounded-xl border border-accent bg-surface p-2 shadow-[var(--ring)]">
        <textarea
          ref={ta}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          aria-label="Edit message"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && val.trim()) {
              setEditing(false);
              onEdit(m.id, val.trim());
            }
            if (e.key === "Escape") setEditing(false);
          }}
          className="max-h-60 w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-6 outline-none"
        />
        <div className="flex justify-end gap-2 pt-1">
          <Button size="sm" variant="ghost" onClick={() => (setVal(m.content), setEditing(false))}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!val.trim() || busy}
            onClick={() => {
              setEditing(false);
              onEdit(m.id, val.trim());
            }}
          >
            Save and retry
          </Button>
        </div>
      </div>
    );

  return (
    <div className="group flex max-w-[88%] flex-col items-end sm:max-w-[80%]">
      {m.attachments && m.attachments.length > 0 && (
        <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
          {m.attachments.map((a) =>
            a.previewUrl ? (
              <img key={a.id} src={a.previewUrl} alt={a.name} className="h-20 w-20 rounded-lg border border-border object-cover" />
            ) : (
              <span key={a.id} className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted">
                <FileText size={13} aria-hidden />
                <span className="max-w-[160px] truncate">{a.name}</span>
              </span>
            ),
          )}
        </div>
      )}
      {m.content && <div className="whitespace-pre-wrap break-words rounded-xl bg-active px-3.5 py-2.5 text-[15px] leading-6"><SkillText text={m.content} /></div>}
      <div className={cn(actionRow, "opacity-0 focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100")}>
        <span className="mr-1.5 text-2xs text-subtle">{clock(m.createdAt)}</span>
        <IconButton icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy"} size="sm" onClick={() => copy(m.content)} />
        <IconButton icon={Pencil} label="Edit and retry" size="sm" disabled={busy} onClick={() => setEditing(true)} />
      </div>
    </div>
  );
}

function AssistantMessage({ m, isLast, busy, onRegenerate, onFeedback }: Omit<Props, "onEdit">) {
  const { copied, copy } = useCopy();
  const streaming = m.status === "streaming";
  const parts = m.parts?.length ? m.parts : legacyParts(m);
  return (
    <div className="group flex w-full gap-3">
      <BrandMark className="mt-0.5 h-7 w-7" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col">
          {parts.map((part, i) =>
            part.type === "text" ? (
              <div key={`text-${i}`} className="relative" data-part="text">
                <Markdown>{part.text}</Markdown>
                {streaming && i === parts.length - 1 && <motion.span className="ml-0.5 inline-block h-[15px] w-[2px] translate-y-[2px] rounded-full bg-accent align-baseline" animate={{ opacity: [1, 0.15, 1] }} transition={{ repeat: Infinity, duration: 1 }} aria-hidden />}
              </div>
            ) : (
              <div key={part.step.id} data-part="step">
                <StepCard s={part.step} />
              </div>
            ),
          )}
        </div>
        {streaming && m.phase && (
          <div className="mt-2">
            <PhaseIndicator phase={m.phase} />
          </div>
        )}

        {m.files && m.files.length > 0 && <SentFiles files={m.files} />}

        {m.sources && m.sources.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-muted">
              Sources
            </div>
            <div className="flex flex-wrap gap-2">
              {m.sources.map((s, i) => (
                <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs transition-colors hover:border-border-strong hover:bg-surface-2">
                  <span className="flex h-4 w-4 items-center justify-center rounded bg-active text-[10px] font-medium text-muted">{i + 1}</span>
                  <Globe size={12} className="text-subtle" aria-hidden />
                  <span className="truncate text-muted">{s.domain}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {m.status === "error" && (
          <div className="mt-2 flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-3" role="alert">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-danger">Something went wrong</p>
              <p className="mt-0.5 break-words text-[13px] text-muted">{m.error}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="sm" icon={RefreshCw} onClick={() => onRegenerate(m.id)} disabled={busy}>
                  Retry
                </Button>
                {/Settings/.test(m.error ?? "") && (
                  <Button size="sm" variant="ghost" icon={Settings} onClick={() => navigate("/settings/models")}>
                    Open settings
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
        {m.status === "stopped" && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-subtle">
            <SquareSlash size={12} aria-hidden /> Generation stopped
          </p>
        )}

        {!streaming && m.status !== "error" && (
          <div className={cn(actionRow, "-ml-1.5", !isLast && "opacity-0 focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100")}>
            <IconButton icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy response"} size="sm" onClick={() => copy(m.content)} />
            <IconButton icon={RefreshCw} label="Regenerate" size="sm" disabled={busy} onClick={() => onRegenerate(m.id)} />
            <IconButton icon={ThumbsUp} label="Good response" size="sm" active={m.feedback === "up"} className={m.feedback === "up" ? "text-success" : ""} onClick={() => onFeedback(m.id, "up")} />
            <IconButton icon={ThumbsDown} label="Bad response" size="sm" active={m.feedback === "down"} className={m.feedback === "down" ? "text-danger" : ""} onClick={() => onFeedback(m.id, "down")} />
            <span className="ml-2 text-2xs text-subtle">
              {clock(m.createdAt)}
              {m.model ? ` · ${m.model}` : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export const MessageView = memo(function MessageView(p: Props) {
  const fresh = Date.now() - p.m.createdAt < 2500;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: ease.out }}
      className={cn("flex w-full", p.m.role === "user" ? "justify-end" : "justify-start")}
      data-role={p.m.role}
    >
      {p.m.role === "user" ? <UserMessage m={p.m} busy={p.busy} onEdit={p.onEdit} /> : <AssistantMessage {...p} />}
    </motion.div>
  );
});
