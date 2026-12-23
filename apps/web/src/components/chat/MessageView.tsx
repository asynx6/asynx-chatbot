import { AlertCircle, Check, Copy, FileText, GitBranch, Globe, Pencil, Pin, PinOff, RefreshCw, Sparkles, SquareSlash, ThumbsDown, ThumbsUp } from "lucide-react";
import { motion } from "motion/react";
import { memo, useState } from "react";
import type { Message } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { useCopy } from "@/lib/hooks";
import { ease } from "@/lib/motion";
import { cn } from "@/utils/cn";
import { Button, IconButton } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Controls";
import { Markdown } from "./Markdown";
import { ToolSteps } from "./ToolSteps";

export interface MessageActions {
  onRegenerate: () => void;
  onEdit: (message: Message, content: string) => void;
  onBranch: (message: Message) => void;
  onFlag: (message: Message, change: { pinned?: boolean; feedback?: -1 | 0 | 1 }) => void;
}

interface Props extends MessageActions {
  conversationId: string;
  message: Message;
  isLast: boolean;
  /** A run is in progress in this conversation. */
  busy: boolean;
}

const fileName = (path: string) => path.split("/").pop()?.replace(/^[a-z0-9]+-\d-/, "") ?? path;

function Attachments({ paths }: { paths: string[] }) {
  if (!paths?.length) return null;
  return (
    <ul className="attachments mb-1.5 flex flex-wrap justify-end gap-1.5">
      {paths.map((path) => (
        <li key={path} className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted">
          <FileText size={13} aria-hidden /><span className="max-w-[180px] truncate">{fileName(path)}</span>
        </li>
      ))}
    </ul>
  );
}

function Sources({ message }: { message: Message }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy();
  const sources = [...new Map(message.steps.flatMap((s) => s.sources ?? []).map((s) => [s.n, s])).values()].sort((a, b) => a.n - b.n);
  if (!sources.length) return null;
  return (
    <section className="mt-4" aria-label={t.chat.sources}>
      <div className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted">
        {t.chat.sources}
        <IconButton icon={copied ? Check : Copy} label={t.chat.copySources} size="sm" onClick={() => void copy(sources.map((s) => `[${s.n}] ${s.title} ${s.url}`).join("\n"))} />
      </div>
      <ol className="flex flex-wrap gap-2">
        {sources.map((s) => (
          <li key={s.n} className="max-w-full">
            <a href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}
              className="flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs transition-colors hover:border-border-strong hover:bg-surface-2">
              <span className="flex h-4 min-w-4 items-center justify-center rounded bg-active px-0.5 text-[10px] font-medium text-muted">{s.n}</span>
              <Globe size={12} className="shrink-0 text-subtle" aria-hidden />
              <span className="max-w-[220px] truncate">{s.title}</span>
              <span className="truncate text-subtle">{new URL(s.url).hostname}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

export const MessageView = memo(function MessageView({ conversationId, message, isLast, busy, onRegenerate, onEdit, onBranch, onFlag }: Props) {
  const { t, error, language } = useI18n();
  const { copied, copy } = useCopy();
  const [editing, setEditing] = useState<string | null>(null);
  const user = message.role === "user";
  const active = busy && isLast && !user;
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(message.createdAt));
  const submitEdit = () => {
    if (!editing?.trim() || busy) return;
    onEdit(message, editing.trim());
    setEditing(null);
  };

  const actions = !active && editing === null && (
    <div className={cn("mt-1.5 flex flex-wrap items-center gap-0.5 transition-opacity", user ? "justify-end" : "-ml-1.5",
      !isLast && "opacity-0 focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100")}>
      <IconButton icon={copied ? Check : Copy} label={copied ? t.common.copied : t.common.copy} size="sm" onClick={() => void copy(message.content)} />
      {user && !busy && <IconButton icon={Pencil} label={t.chat.editResend} size="sm" onClick={() => setEditing(message.content)} />}
      {!user && isLast && !busy && <IconButton icon={RefreshCw} label={t.chat.regenerate} size="sm" onClick={onRegenerate} />}
      {!busy && <IconButton icon={GitBranch} label={t.chat.branch} size="sm" onClick={() => onBranch(message)} />}
      <IconButton icon={message.pinned ? PinOff : Pin} label={message.pinned ? t.chat.unpin : t.chat.pin} size="sm" active={message.pinned}
        onClick={() => onFlag(message, { pinned: !message.pinned })} />
      {!user && ([1, -1] as const).map((value) => (
        <IconButton key={value} icon={value === 1 ? ThumbsUp : ThumbsDown} label={value === 1 ? t.chat.helpful : t.chat.unhelpful} size="sm"
          active={message.feedback === value} aria-pressed={message.feedback === value}
          onClick={() => onFlag(message, { feedback: message.feedback === value ? 0 : value })} />
      ))}
      <span className="ml-2 text-2xs text-subtle">
        <time dateTime={message.createdAt}>{time}</time>
        {!user && message.model && ` · ${message.model}`}
        {message.inputTokens !== null && message.outputTokens !== null && ` · ${t.chat.tokens(message.inputTokens, message.outputTokens)}`}
        {message.latencyMs !== null && ` · ${(message.latencyMs / 1000).toFixed(1)} s`}
      </span>
    </div>
  );

  return (
    <motion.article
      initial={Date.now() - new Date(message.createdAt).getTime() < 2500 ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: ease.out }}
      className={cn("message group flex w-full", user ? "justify-end" : "gap-3")} data-role={message.role}>
      {user ? (
        editing !== null ? (
          <div className="w-full space-y-2">
            <Textarea autoFocus aria-label={t.chat.editResend} value={editing} onChange={(e) => setEditing(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitEdit();
                if (e.key === "Escape") setEditing(null);
              }} />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
              <Button size="sm" variant="primary" disabled={busy || !editing.trim()} onClick={submitEdit}>{t.chat.send}</Button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-[88%] flex-col items-end sm:max-w-[80%]">
            <Attachments paths={message.attachments} />
            <div className="whitespace-pre-wrap break-words rounded-xl bg-active px-3.5 py-2.5 text-[15px] leading-6 [overflow-wrap:anywhere]">{message.content}</div>
            {actions}
          </div>
        )
      ) : (
        <>
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-text" aria-hidden><Sparkles size={13} strokeWidth={2} /></span>
          <div className="min-w-0 flex-1">
            <ToolSteps conversationId={conversationId} steps={message.steps} />
            {message.content && <Markdown>{message.content}</Markdown>}
            {active && !message.steps.some((s) => s.status === "pending_approval") && (
              <p role="status" className="mt-1 flex items-center gap-2 text-[13px] text-muted">
                <motion.span className="h-2 w-2 rounded-full bg-accent" animate={{ opacity: [1, 0.2, 1] }} transition={{ repeat: Infinity, duration: 1.1 }} />
                {message.content ? t.chat.generating : t.chat.thinking}
              </p>
            )}
            <Sources message={message} />
            {message.status === "interrupted" && <p className="mt-2 flex items-center gap-1.5 text-xs text-warning"><SquareSlash size={12} aria-hidden /> {t.chat.interrupted}</p>}
            {message.error && (
              <p role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
                <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />{error(message.error)}
              </p>
            )}
            {actions}
          </div>
        </>
      )}
    </motion.article>
  );
});
