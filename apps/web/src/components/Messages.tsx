import { useState } from "react";
import type { Message, ToolStep } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { decide } from "../lib/runs";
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
  onRegenerate: () => void;
  onEdit: (message: Message, content: string) => void;
}

export function Messages({ conversationId, messages, running, onRegenerate, onEdit }: Props) {
  const { t, error, language } = useI18n();
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" });

  return messages.map((message, index) => {
    const last = index === messages.length - 1;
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
            {message.inputTokens !== null && message.outputTokens !== null && (
              <span className="muted">{t.chat.tokens(message.inputTokens, message.outputTokens)}</span>
            )}
            {message.latencyMs !== null && <span className="muted">{(message.latencyMs / 1000).toFixed(1)} s</span>}
          </footer>
        )}
      </article>
    );
  });
}
