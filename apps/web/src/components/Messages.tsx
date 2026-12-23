import { useState } from "react";
import type { Message, ToolStep } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { useNavigate } from "react-router";
import { Icon } from "./Icon";
import { api } from "../lib/api";
import { decide, updateMessage } from "../lib/runs";
import { Markdown } from "./Markdown";

function Step({ conversationId, step }: { conversationId: string; step: ToolStep }) {
  const { t, error } = useI18n();
  const [failure, setFailure] = useState<string | null>(null);
  const pending = step.status === "pending_approval";
  const summary = String(step.input.command ?? step.input.path ?? step.input.query ?? step.input.url ?? step.input.name ?? "");
  const answer = (approved: boolean) => decide(conversationId, step.id, approved).catch((e) => setFailure(error(e)));
  return (
    <details className={`step ${step.status}`} open={pending || undefined}>
      <summary>
        <code>{step.tool}</code> <span className="step-summary">{summary}</span>
        <span className="badge">{t.steps[step.status]}</span>
      </summary>
      <pre>{Object.entries(step.input).map(([key, value]) => `${key}: ${String(value)}`).join("\n")}</pre>
      {step.output && <pre>{step.output}</pre>}
      {pending && (
        <div className="row">
          <button type="button" onClick={() => void answer(true)}>{t.steps.approve}</button>
          <button type="button" className="ghost" onClick={() => void answer(false)}>{t.steps.deny}</button>
        </div>
      )}
      {failure && <p className="error">{failure}</p>}
    </details>
  );
}

function Sources({ message }: { message: Message }) {
  const { t } = useI18n();
  const sources = [...new Map(message.steps.flatMap((s) => s.sources ?? []).map((s) => [s.n, s])).values()].sort((a, b) => a.n - b.n);
  if (!sources.length) return null;
  return (
    <section className="sources" aria-label={t.chat.sources}>
      <div className="row spread">
        <strong>{t.chat.sources}</strong>
        <button type="button" className="ghost small" onClick={() =>
          void navigator.clipboard.writeText(sources.map((s) => `[${s.n}] ${s.title} ${s.url}`).join("\n"))}>{t.common.copy}</button>
      </div>
      <ol className="list">
        {sources.map((source) => (
          <li key={source.n}>
            <a className="source" href={source.url} target="_blank" rel="noopener noreferrer">
              <span>[{source.n}] {source.title}</span>
              <span className="muted">{new URL(source.url).hostname}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface Props {
  conversationId: string;
  messages: Message[];
  running: boolean;
  find: string;
  onlyPinned: boolean;
  onRegenerate: () => void;
  onEdit: (message: Message, content: string) => void;
}

export function Messages({ conversationId, messages, running, find, onlyPinned, onRegenerate, onEdit }: Props) {
  const navigate = useNavigate();
  const [failure, setFailure] = useState<string | null>(null);
  const { t, error, language } = useI18n();
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" });

  const base = `/api/conversations/${conversationId}`;
  const attempt = (action: () => Promise<unknown>) => {
    setFailure(null);
    void action().catch((e) => setFailure(error(e)));
  };
  const flag = (message: Message, change: { pinned?: boolean; feedback?: -1 | 0 | 1 }) => attempt(async () => {
    await api(`${base}/messages/${message.id}`, "PATCH", change);
    updateMessage(conversationId, message.id, change);
  });
  const needle = find.trim().toLowerCase();
  const visible = messages.filter((m) => (!onlyPinned || m.pinned) && (!needle || m.content.toLowerCase().includes(needle)));

  return <>
    {failure && <p className="error" role="alert">{failure}</p>}
    {visible.length === 0 && messages.length > 0 && <p className="muted">{t.nav.noResults}</p>}
    {visible.map((message) => {
    const last = message === messages.at(-1);
    const active = running && last && message.role === "assistant";
    return (
      <article key={message.id} className={`message ${message.role}`}>
        <header>
          <strong>{message.role === "user" ? t.chat.you : message.model}</strong>
          <time dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time>
        </header>
        {message.steps.map((step) => <Step key={step.id} conversationId={conversationId} step={step} />)}
        {editing?.id === message.id ? (
          <form onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) { onEdit(message, editing.text); setEditing(null); } }}>
            <textarea aria-label={t.chat.editResend} rows={4} value={editing.text} autoFocus
              onChange={(e) => setEditing({ id: message.id, text: e.target.value })} />
            <div className="row">
              <button type="submit" disabled={running}>{t.chat.send}</button>
              <button type="button" className="ghost" onClick={() => setEditing(null)}>{t.common.cancel}</button>
            </div>
          </form>
        ) : message.role === "user" ? <p className="user-text">{message.content}</p> : <Markdown text={message.content} />}
        {message.attachments?.length > 0 && (
          <ul className="chips">{message.attachments.map((path) => <li key={path}><Icon name="attach" /> {path.split("/").pop()?.replace(/^[a-z0-9]+-\d-/, "")}</li>)}</ul>
        )}
        <Sources message={message} />
        {active && !message.content && !message.steps.length && <p className="muted pulse">{t.chat.thinking}</p>}
        {message.status === "interrupted" && <p className="warning">{t.chat.interrupted}</p>}
        {message.error && <p className="error" role="alert">{error(message.error)}</p>}
        {!active && editing?.id !== message.id && (
          <footer>
            <button type="button" className="ghost small" onClick={() => void navigator.clipboard.writeText(message.content)}>{t.common.copy}</button>
            {message.role === "user" && !running && (
              <button type="button" className="ghost small" onClick={() => setEditing({ id: message.id, text: message.content })}>{t.chat.editResend}</button>
            )}
            {message.role === "assistant" && last && !running && (
              <button type="button" className="ghost small" onClick={onRegenerate}>{t.chat.regenerate}</button>
            )}
            {!running && (
              <button type="button" className="ghost small" onClick={() => attempt(async () => {
                const branch = await api<{ id: string }>(`${base}/branch`, "POST", { messageId: message.id });
                await navigate(`/c/${branch.id}`);
              })}>{t.chat.branch}</button>
            )}
            <button type="button" className="ghost small" aria-pressed={message.pinned} onClick={() => flag(message, { pinned: !message.pinned })}>
              {message.pinned ? t.chat.unpin : t.chat.pin}
            </button>
            {message.role === "assistant" && ([1, -1] as const).map((value) => (
              <button key={value} type="button" className="ghost small" aria-pressed={message.feedback === value}
                aria-label={value === 1 ? t.chat.helpful : t.chat.unhelpful}
                onClick={() => flag(message, { feedback: message.feedback === value ? 0 : value })}><Icon name={value === 1 ? "up" : "down"} /></button>
            ))}
            {message.inputTokens !== null && message.outputTokens !== null && (
              <span className="muted">{t.chat.tokens(message.inputTokens, message.outputTokens)}</span>
            )}
            {message.latencyMs !== null && <span className="muted">{(message.latencyMs / 1000).toFixed(1)} s</span>}
          </footer>
        )}
      </article>
    );
  })}
  </>;
}
