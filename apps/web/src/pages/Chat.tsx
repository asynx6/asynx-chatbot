import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { AgentMode, ApprovalPolicy, Conversation, Message, Provider } from "../../../../packages/shared/src";
import { Messages } from "../components/Messages";
import { Workspace } from "../components/Workspace";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { loadThread, startRun, stopRun, useThread } from "../lib/runs";

function useStored(key: string, initial: string) {
  const [, setVersion] = useState(0);
  const update = (next: string) => { localStorage.setItem(key, next); setVersion((v) => v + 1); };
  return [localStorage.getItem(key) ?? initial, update] as const;
}

export function Chat() {
  const { id } = useParams();
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const thread = useThread(id);
  const providers = useQuery({ queryKey: ["providers"], queryFn: () => api<Provider[]>("/api/providers") });
  const conversations = useQuery({ queryKey: ["conversations", ""], queryFn: () => api<Conversation[]>("/api/conversations") });
  const conversation = conversations.data?.find((c) => c.id === id);

  const [storedProvider, setProvider] = useStored("asynxchat.provider", "");
  const provider = providers.data?.find((p) => p.id === storedProvider) ?? providers.data?.[0];
  const [storedModel, setModel] = useStored(`asynxchat.model.${provider?.id}`, "");
  const model = storedModel || provider?.defaultModel || "";
  const models = useQuery({
    queryKey: ["models", provider?.id],
    queryFn: () => api<{ models: string[] }>(`/api/providers/${provider!.id}/models`),
    enabled: Boolean(provider),
    retry: false,
  });
  const [mode, setMode] = useStored("asynxchat.mode", "chat");
  // The trusted policy is intentionally not persisted: each visit starts by asking.
  const [policy, setPolicy] = useState<ApprovalPolicy>("ask");
  const [panel, setPanel] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const draftKey = `asynxchat.draft.${id ?? "new"}`;
  // Keyed by conversation, so a render never shows or sends another conversation's draft.
  const [typed, setTyped] = useState({ key: draftKey, value: localStorage.getItem(draftKey) ?? "" });
  const draft = typed.key === draftKey ? typed.value : localStorage.getItem(draftKey) ?? "";

  useEffect(() => {
    setFailure(null);
    setPolicy("ask");
  }, [draftKey]);
  useEffect(() => { if (id) void loadThread(id); }, [id]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [thread.messages]);
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }, [thread.running, queryClient]);

  const write = (value: string) => {
    setTyped({ key: draftKey, value });
    if (value) localStorage.setItem(draftKey, value);
    else localStorage.removeItem(draftKey);
  };
  const ready = Boolean(provider && model.trim()) && !thread.running;
  const options = () => ({ providerId: provider!.id, model: model.trim(), mode: mode as AgentMode, policy });

  const send = async () => {
    const content = draft.trim();
    if (!content || !ready) return;
    setFailure(null);
    try {
      let target = id;
      if (!target) {
        target = (await api<Conversation>("/api/conversations", "POST", {})).id;
        write("");
        await navigate(`/c/${target}`);
      }
      write("");
      void startRun(target, { ...options(), content });
    } catch (e) {
      setFailure(error(e));
    }
  };
  const edit = (message: Message, content: string) => {
    if (ready) void startRun(id!, { ...options(), content, editMessageId: message.id });
  };

  const change = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    } catch (e) {
      setFailure(error(e));
    }
  };

  return (
    <div className="chat-layout">
      <section className="chat">
        <header className="topbar">
          <select aria-label={t.chat.provider} value={provider?.id ?? ""} onChange={(e) => setProvider(e.target.value)}>
            {providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input aria-label={t.chat.model} placeholder={t.chat.model} list="models" value={model} spellCheck={false}
            onChange={(e) => setModel(e.target.value)} />
          <datalist id="models">{models.data?.models.map((m) => <option key={m} value={m} />)}</datalist>
          <select aria-label={t.chat.mode} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="chat">{t.chat.modeChat}</option>
            <option value="agent">{t.chat.modeAgent}</option>
          </select>
          {mode === "agent" && (
            <select aria-label={t.chat.policy} value={policy} onChange={(e) => setPolicy(e.target.value as ApprovalPolicy)}>
              <option value="ask">{t.chat.policyAsk}</option>
              <option value="auto">{t.chat.policyAuto}</option>
              <option value="readonly">{t.chat.policyReadonly}</option>
            </select>
          )}
          <span className="spacer" />
          {conversation && (
            <details className="menu">
              <summary aria-label={conversation.title}>⋯</summary>
              <div>
                <button type="button" className="ghost" onClick={() => {
                  const title = prompt(t.chat.rename, conversation.title)?.trim();
                  if (title) void change(() => api(`/api/conversations/${id}`, "PATCH", { title }));
                }}>{t.chat.rename}</button>
                <button type="button" className="ghost" onClick={() => void change(() =>
                  api(`/api/conversations/${id}`, "PATCH", { pinned: !conversation.pinned }))}>{conversation.pinned ? t.chat.unpin : t.chat.pin}</button>
                <a className="button ghost" href={`/api/conversations/${id}/export?format=md`} download>{t.chat.exportMd}</a>
                <a className="button ghost" href={`/api/conversations/${id}/export?format=json`} download>{t.chat.exportJson}</a>
                <button type="button" className="danger" onClick={() => {
                  if (confirm(t.chat.confirmDelete)) void change(async () => { await api(`/api/conversations/${id}`, "DELETE"); await navigate("/"); });
                }}>{t.common.delete}</button>
              </div>
            </details>
          )}
          <button type="button" className="ghost" disabled={!id} aria-pressed={panel} onClick={() => setPanel(!panel)}>{t.chat.workspace}</button>
        </header>

        <div className="thread">
          <div className="column">
            {id && !thread.loaded && <p className="muted">{t.common.loading}</p>}
            {thread.messages.length === 0 && (!id || thread.loaded) && (
              <div className="empty">
                <h1>{t.chat.emptyTitle}</h1>
                <p className="muted">{providers.data?.length === 0 ? t.chat.needProvider : t.chat.emptyBody}</p>
                {providers.data?.length === 0 && <Link className="button" to="/providers">{t.chat.addProvider}</Link>}
              </div>
            )}
            {id && <Messages conversationId={id} messages={thread.messages} running={thread.running}
              onRegenerate={() => { if (ready) void startRun(id, options()); }} onEdit={edit} />}
            <div ref={bottom} />
          </div>
        </div>

        <form className="composer column" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {(failure || thread.error) && <p className="error" role="alert">{failure ?? error(thread.error)}</p>}
          <div className="composer-box">
            <textarea aria-label={t.chat.placeholder} placeholder={t.chat.placeholder} value={draft} rows={2}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
              }} />
            {thread.running
              ? <button type="button" className="danger" onClick={() => void change(() => stopRun(id!))}>{t.chat.stop}</button>
              : <button type="submit" disabled={!ready || !draft.trim()}>{t.chat.send}</button>}
          </div>
        </form>
      </section>
      {panel && id && <Workspace key={id} conversationId={id} version={thread.workspaceVersion} locked={thread.running} onClose={() => setPanel(false)} />}
    </div>
  );
}
