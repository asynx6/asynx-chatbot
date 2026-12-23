import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, MoreHorizontal, PanelRight, Pin, Search, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { AgentMode, ApprovalPolicy, Conversation, Message } from "../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { useModelChoice, useStored } from "@/lib/model";
import { rememberModel } from "@/lib/recent";
import { loadThread, startRun, stopRun, updateMessage, useThread } from "@/lib/runs";
import { Composer } from "@/components/chat/Composer";
import { useConversationActions } from "@/components/chat/ConversationActions";
import { MessageView } from "@/components/chat/MessageView";
import { ModelDialog } from "@/components/chat/ModelDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Input, Spinner } from "@/components/ui/Controls";
import { DropdownMenu } from "@/components/ui/Menu";
import { WorkspacePanel } from "@/components/workspace/WorkspacePanel";

export function Chat() {
  const { id } = useParams();
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const thread = useThread(id);
  const choice = useModelChoice();
  const { providers, provider, model } = choice;
  const stored = useQuery({
    queryKey: ["conversations", "one", id],
    queryFn: () => api<{ conversation: Conversation }>(`/api/conversations/${id}`),
    enabled: Boolean(id),
  });
  const conversation = stored.data?.conversation;
  const { items, dialogs } = useConversationActions(conversation);
  const [find, setFind] = useState<string | null>(null);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [mode, setMode] = useStored("asynxchat.mode", "chat");
  // The trusted policy is intentionally not persisted: each visit starts by asking.
  const [policy, setPolicy] = useState<ApprovalPolicy>("ask");
  const [panel, setPanel] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    setFailure(null);
    setPolicy("ask");
    setFind(null);
    setOnlyPinned(false);
    setAway(false);
    stick.current = true;
  }, [id]);
  useEffect(() => { if (id) void loadThread(id); }, [id]);
  useEffect(() => { if (stick.current) bottom.current?.scrollIntoView({ block: "end" }); }, [thread.messages]);
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }, [thread.running, queryClient]);

  const ready = Boolean(provider && model.trim()) && !thread.running;
  const options = () => {
    rememberModel(provider!.id, model.trim());
    stick.current = true;
    return { providerId: provider!.id, model: model.trim(), mode: mode as AgentMode, policy };
  };

  const creating = useRef<Promise<string> | null>(null);
  const ensureConversation = async () => {
    if (id) return id;
    creating.current ??= api<Conversation>("/api/conversations", "POST", {}).then(async (created) => {
      await navigate(`/c/${created.id}`);
      return created.id;
    }).finally(() => { creating.current = null; });
    return creating.current;
  };
  const attempt = async (action: () => Promise<unknown>) => {
    setFailure(null);
    try {
      await action();
    } catch (e) {
      setFailure(error(e));
    }
  };
  const send = (content: string, attachments: string[]) =>
    attempt(async () => { void startRun(await ensureConversation(), { ...options(), content, attachments }); });

  // Stable identities are not needed: MessageView only re-renders when its thread changes.
  const actions = {
    onRegenerate: () => { if (ready) void startRun(id!, options()); },
    onEdit: (message: Message, content: string) => { if (ready) void startRun(id!, { ...options(), content, editMessageId: message.id }); },
    onBranch: (message: Message) => void attempt(async () => {
      const branch = await api<{ id: string }>(`/api/conversations/${id}/branch`, "POST", { messageId: message.id });
      await navigate(`/c/${branch.id}`);
    }),
    onFlag: (message: Message, change: { pinned?: boolean; feedback?: -1 | 0 | 1 }) => void attempt(async () => {
      await api(`/api/conversations/${id}/messages/${message.id}`, "PATCH", change);
      updateMessage(id!, message.id, change);
    }),
  };

  const needle = find?.trim().toLowerCase() ?? "";
  const visible = thread.messages.filter((m) => (!onlyPinned || m.pinned) && (!needle || m.content.toLowerCase().includes(needle)));
  const empty = thread.messages.length === 0 && (!id || thread.loaded);
  const noProvider = providers.data?.length === 0;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader title={conversation && id ? conversation.title || t.nav.untitled : t.nav.newChat} actions={
          <>
            {id && thread.messages.length > 0 && (
              <>
                <IconButton icon={Search} label={t.chat.find} active={find !== null} onClick={() => setFind(find === null ? "" : null)} />
                <IconButton icon={Pin} label={t.chat.pinnedOnly} active={onlyPinned} aria-pressed={onlyPinned} onClick={() => setOnlyPinned(!onlyPinned)} />
              </>
            )}
            {conversation && id && (
              <DropdownMenu items={items} align="end">
                <IconButton icon={MoreHorizontal} label={t.chat.conversationMenu} aria-haspopup="menu" />
              </DropdownMenu>
            )}
            <IconButton icon={PanelRight} label={t.chat.workspace} disabled={!id} active={panel} aria-pressed={panel} onClick={() => setPanel(!panel)} />
          </>
        } />
        {dialogs}
        {find !== null && (
          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <Input autoFocus icon={Search} type="search" aria-label={t.chat.find} placeholder={t.chat.find} value={find} onChange={(e) => setFind(e.target.value)} />
            <IconButton icon={X} label={t.common.close} onClick={() => setFind(null)} />
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scroller} className="thread min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
            onScroll={() => {
              const el = scroller.current!;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              setAway(!stick.current);
            }}>
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 px-4 py-6">
              {id && !thread.loaded && <div className="flex justify-center py-10"><Spinner /></div>}
              {empty && (
                <div className="m-auto flex flex-col items-center py-8 text-center">
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent-text"><Sparkles size={20} aria-hidden /></span>
                  <h2 className="text-xl font-semibold tracking-tight">{t.chat.emptyTitle}</h2>
                  <p className="mt-1 text-[13px] text-muted">{noProvider ? t.chat.needProvider : t.chat.emptyBody}</p>
                  {noProvider && <Button variant="primary" className="mt-4" onClick={() => void navigate("/providers")}>{t.chat.addProvider}</Button>}
                </div>
              )}
              {visible.length === 0 && thread.messages.length > 0 && <p className="text-center text-[13px] text-muted">{t.nav.noResults}</p>}
              {id && visible.map((m) => (
                <MessageView key={m.id} conversationId={id} message={m} isLast={m === thread.messages.at(-1)} busy={thread.running} {...actions} />
              ))}
              <div ref={bottom} />
            </div>
          </div>
          <AnimatePresence>
            {away && !empty && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                <IconButton icon={ArrowDown} label={t.chat.scrollLatest} variant="secondary" className="pointer-events-auto rounded-full shadow-md"
                  onClick={() => { stick.current = true; bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="safe-bottom shrink-0 px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
          <div className="mx-auto w-full max-w-3xl">
            <Composer conversationId={id} ensureConversation={ensureConversation} ready={ready} running={thread.running}
              error={failure ?? (thread.error ? error(thread.error) : null)} onSend={send}
              onStop={() => void attempt(() => stopRun(id!))}
              mode={mode as AgentMode} onMode={setMode} policy={policy} onPolicy={setPolicy}
              modelPicker={<ModelDialog choice={choice} onError={(e) => setFailure(error(e))} />} />
          </div>
        </div>
      </div>
      {panel && id && <WorkspacePanel key={id} conversationId={id} version={thread.workspaceVersion} locked={thread.running} onClose={() => setPanel(false)} />}
    </div>
  );
}
