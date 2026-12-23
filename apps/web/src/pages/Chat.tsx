import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { AgentMode, ApprovalPolicy, Conversation, Message, Provider } from "../../../../packages/shared/src";
import { Composer } from "../components/Composer";
import { ConversationMenu } from "../components/ConversationMenu";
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
  const stored = useQuery({
    queryKey: ["conversations", "one", id],
    queryFn: () => api<{ conversation: Conversation }>(`/api/conversations/${id}`),
    enabled: Boolean(id),
  });
  const conversation = stored.data?.conversation;
  const [find, setFind] = useState("");
  const [onlyPinned, setOnlyPinned] = useState(false);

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
  useEffect(() => {
    setFailure(null);
    setPolicy("ask");
    setFind("");
    setOnlyPinned(false);
  }, [id]);
  useEffect(() => { if (id) void loadThread(id); }, [id]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [thread.messages]);
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }, [thread.running, queryClient]);

  const ready = Boolean(provider && model.trim()) && !thread.running;
  const options = () => ({ providerId: provider!.id, model: model.trim(), mode: mode as AgentMode, policy });

  const creating = useRef<Promise<string> | null>(null);
  const ensureConversation = async () => {
    if (id) return id;
    creating.current ??= api<Conversation>("/api/conversations", "POST", {}).then(async (created) => {
      await navigate(`/c/${created.id}`);
      return created.id;
    }).finally(() => { creating.current = null; });
    return creating.current;
  };
  const send = async (content: string, attachments: string[]) => {
    setFailure(null);
    try {
      void startRun(await ensureConversation(), { ...options(), content, attachments });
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
          {id && thread.messages.length > 0 && (
            <>
              <input type="search" className="find" aria-label={t.chat.find} placeholder={t.chat.find} value={find} onChange={(e) => setFind(e.target.value)} />
              <button type="button" className="ghost" aria-pressed={onlyPinned} title={t.chat.pinnedOnly} aria-label={t.chat.pinnedOnly}
                onClick={() => setOnlyPinned(!onlyPinned)}>★</button>
            </>
          )}
          {conversation && <ConversationMenu conversation={conversation} change={change} />}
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
            {id && <Messages conversationId={id} find={find} onlyPinned={onlyPinned} messages={thread.messages} running={thread.running}
              onRegenerate={() => { if (ready) void startRun(id, options()); }} onEdit={edit} />}
            <div ref={bottom} />
          </div>
        </div>

        <Composer conversationId={id} ensureConversation={ensureConversation} ready={ready} running={thread.running}
          error={failure ?? (thread.error ? error(thread.error) : null)} onSend={send}
          onStop={() => void change(() => stopRun(id!))} />
      </section>
      {panel && id && <Workspace key={id} conversationId={id} version={thread.workspaceVersion} locked={thread.running} onClose={() => setPanel(false)} />}
    </div>
  );
}
