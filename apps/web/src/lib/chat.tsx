import { buildTeam } from "./team";
import { currentPath } from "@/lib/router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AttachmentMeta, Conversation, Message, Phase, Step } from "./types";
import { addStepPart, appendText, endStepPart, settleParts } from "./parts";
import { runCompletion, EngineError, type Hooks } from "./engine";
import { listModels, useSettings } from "./settings";
import { uid, useWorkspace } from "./workspace";
import { useToast } from "@/components/ui/Toast";
import { save, server } from "./api";

interface Ctx {
  conversations: Conversation[];
  get: (id: string) => Conversation | undefined;
  create: (projectId?: string, researchIds?: string[]) => string;
  setResearch: (convId: string, researchIds: string[]) => void;
  send: (convId: string, text: string, attachments?: AttachmentMeta[]) => void;
  regenerate: (convId: string, assistantId: string) => void;
  editRetry: (convId: string, userMsgId: string, text: string) => void;
  stop: (convId: string) => void;
  isRunning: (convId: string) => boolean;
  rename: (id: string, title: string) => void;
  togglePin: (id: string) => void;
  remove: (id: string) => void;
  setFeedback: (convId: string, msgId: string, fb: Message["feedback"]) => void;
  moveToProject: (id: string, projectId?: string) => void;
  clearAll: () => void;
}
const ChatCtx = createContext<Ctx | null>(null);
export function useChat() {
  const c = useContext(ChatCtx);
  if (!c) throw new Error("ChatProvider missing");
  return c;
}

function load(): Conversation[] {
  const list = server.state.chats as Conversation[] | undefined;
  if (!list) return [];
  // anything that was mid-stream when the page closed is marked stopped
  return list.map((c) => ({
    ...c,
    messages: c.messages.map((m) => {
      if (m.status !== "streaming") return m;
      const now = Date.now();
      return {
        ...m,
        status: "stopped" as const,
        phase: undefined,
        steps: m.steps?.map((s) => (s.status === "running" ? { ...s, status: "done" as const, endedAt: now } : s)),
        parts: m.parts ? settleParts(m.parts, "done", now) : undefined,
      };
    }),
  }));
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const [conversations, setConversations] = useState<Conversation[]>(load);
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const ctrls = useRef<Record<string, AbortController>>({});
  const { settings } = useSettings();
  const { projects, agents } = useWorkspace();
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const { toast } = useToast();
  const sref = useRef({ settings, projects });
  sref.current = { settings, projects };
  const cref = useRef(conversations);
  cref.current = conversations;

  useEffect(() => {
    save("chats", conversations.map((c) => ({ ...c, messages: c.messages.map((m) => ({ ...m, attachments: m.attachments?.map((a) => ({ ...a, previewUrl: undefined })) })) })));
  }, [conversations]);

  const patchMsg = useCallback((cid: string, mid: string, fn: (m: Message) => Message) => {
    setConversations((l) => l.map((c) => (c.id === cid ? { ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === mid ? fn(m) : m)) } : c)));
  }, []);

  const run = useCallback(
    async (cid: string, history: Message[], aid: string) => {
      const { settings: st, projects: pr } = sref.current;
      const models = listModels(st.providers);
      const model = models.find((m) => m.value === st.model) ?? models[0];
      const conv = cref.current.find((c) => c.id === cid);
      const project = pr.find((p) => p.id === conv?.projectId);

      if (!model) {
        patchMsg(cid, aid, (m) => ({ ...m, status: "error", phase: undefined, content: "", steps: [], parts: [], error: "No model is connected. Add one in Settings > Models." }));
        return;
      }

      const ctrl = new AbortController();
      ctrls.current[cid] = ctrl;
      setRunning((r) => ({ ...r, [cid]: true }));
      patchMsg(cid, aid, (m) => ({ ...m, status: "streaming", phase: "thinking", content: "", steps: [], parts: [], files: undefined, error: undefined, sources: undefined, model: model.label }));

      const hooks: Hooks = {
        phase: (p: Phase) => patchMsg(cid, aid, (m) => ({ ...m, phase: p })),
        addStep: (kind, label, detail) => {
          const id = uid("s");
          const step: Step = { id, kind, label, detail, status: "running", startedAt: Date.now() };
          patchMsg(cid, aid, (m) => ({ ...m, steps: [...(m.steps ?? []), step], parts: addStepPart(m.parts, step) }));
          return id;
        },
        endStep: (id, status = "done", detail) => {
          const at = Date.now();
          patchMsg(cid, aid, (m) => ({
            ...m,
            steps: m.steps?.map((s) => (s.id === id ? { ...s, status, endedAt: at, detail: detail ?? s.detail } : s)),
            parts: endStepPart(m.parts, id, status, at, detail),
          }));
        },
        text: (d) => patchMsg(cid, aid, (m) => ({ ...m, content: m.content + d, parts: appendText(m.parts, d) })),
        sources: (s) => patchMsg(cid, aid, (m) => ({ ...m, sources: s })),
        file: (f) => patchMsg(cid, aid, (m) => (m.files?.some((x) => x.name === f.name) ? m : { ...m, files: [...(m.files ?? []), f] })),
      };

      try {
        await runCompletion({
          history,
          settings: st,
          model,
          // Every mode may search when it needs to (subject to Tools and Permissions).
          webSearch: server.webSearch,
          contextFiles: project?.fileIds,
          researchIds: conv?.researchIds,
          conversationId: cid,
          team: buildTeam(agentsRef.current, st),
          mode: st.mode,
          projectInstructions: project?.instructions,
          signal: ctrl.signal,
          hooks,
        });
        const at = Date.now();
        patchMsg(cid, aid, (m) => ({
          ...m,
          status: "done",
          phase: undefined,
          steps: m.steps?.map((s) => (s.status === "running" ? { ...s, status: "done", endedAt: at } : s)),
          parts: settleParts(m.parts, "done", at),
        }));
        if (st.notifications.onComplete && !currentPath().includes(cid)) toast({ title: "Response ready", description: "A conversation finished generating.", kind: "info" });
      } catch (e) {
        const aborted = (e as Error).name === "AbortError";
        const msg = e instanceof EngineError ? e.message : aborted ? "" : (e as Error).message || "Something went wrong.";
        patchMsg(cid, aid, (m) => ({
          ...m,
          status: aborted ? "stopped" : "error",
          phase: undefined,
          error: aborted ? undefined : msg,
          steps: m.steps?.map((s) => (s.status === "running" ? { ...s, status: aborted ? "done" : "error", endedAt: Date.now() } : s)),
          parts: settleParts(m.parts, aborted ? "done" : "error", Date.now()),
        }));
        if (!aborted && st.notifications.onError) toast({ title: "Generation failed", description: msg, kind: "error" });
      } finally {
        delete ctrls.current[cid];
        setRunning((r) => ({ ...r, [cid]: false }));
      }
    },
    [patchMsg, toast],
  );

  const create = useCallback((projectId?: string, researchIds?: string[]) => {
    const id = uid("c");
    const now = Date.now();
    setConversations((l) => [{ id, title: "New chat", createdAt: now, updatedAt: now, projectId, ...(researchIds?.length ? { researchIds: [...new Set(researchIds)].slice(0, 30) } : {}), messages: [] }, ...l]);
    return id;
  }, []);

  const setResearch = useCallback((cid: string, researchIds: string[]) => {
    setConversations((l) => l.map((c) => (c.id === cid ? { ...c, researchIds: [...new Set(researchIds)].slice(0, 30), updatedAt: Date.now() } : c)));
  }, []);

  const send: Ctx["send"] = useCallback(
    (cid, text, attachments) => {
      const user: Message = { id: uid("m"), role: "user", content: text, createdAt: Date.now(), attachments };
      const asst: Message = { id: uid("m"), role: "assistant", content: "", createdAt: Date.now(), status: "streaming", phase: "thinking", steps: [], parts: [] };
      let history: Message[] = [];
      setConversations((l) =>
        l.map((c) => {
          if (c.id !== cid) return c;
          history = [...c.messages, user];
          const title = c.messages.length === 0 ? (text.replace(/\s+/g, " ").trim().slice(0, 52) || attachments?.[0]?.name || "New chat") : c.title;
          return { ...c, title, updatedAt: Date.now(), messages: [...c.messages, user, asst] };
        }),
      );
      queueMicrotask(() => run(cid, history, asst.id));
    },
    [run],
  );

  const regenerate: Ctx["regenerate"] = useCallback(
    (cid, aid) => {
      let history: Message[] = [];
      setConversations((l) =>
        l.map((c) => {
          if (c.id !== cid) return c;
          const idx = c.messages.findIndex((m) => m.id === aid);
          history = c.messages.slice(0, idx);
          return { ...c, messages: c.messages.slice(0, idx + 1) };
        }),
      );
      queueMicrotask(() => run(cid, history, aid));
    },
    [run],
  );

  const editRetry: Ctx["editRetry"] = useCallback(
    (cid, uidm, text) => {
      const asst: Message = { id: uid("m"), role: "assistant", content: "", createdAt: Date.now(), status: "streaming", phase: "thinking", steps: [], parts: [] };
      let history: Message[] = [];
      setConversations((l) =>
        l.map((c) => {
          if (c.id !== cid) return c;
          const idx = c.messages.findIndex((m) => m.id === uidm);
          const edited = { ...c.messages[idx], content: text };
          history = [...c.messages.slice(0, idx), edited];
          return { ...c, updatedAt: Date.now(), messages: [...history, asst] };
        }),
      );
      queueMicrotask(() => run(cid, history, asst.id));
    },
    [run],
  );

  const stop = useCallback((cid: string) => ctrls.current[cid]?.abort(), []);
  const isRunning = useCallback((cid: string) => !!running[cid], [running]);
  const rename = useCallback((id: string, title: string) => setConversations((l) => l.map((c) => (c.id === id ? { ...c, title: title.trim() || c.title } : c))), []);
  const togglePin = useCallback((id: string) => setConversations((l) => l.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))), []);
  const remove = useCallback((id: string) => {
    ctrls.current[id]?.abort();
    setConversations((l) => l.filter((c) => c.id !== id));
  }, []);
  const setFeedback = useCallback((cid: string, mid: string, fb: Message["feedback"]) => patchMsg(cid, mid, (m) => ({ ...m, feedback: m.feedback === fb ? undefined : fb })), [patchMsg]);
  const moveToProject = useCallback((id: string, projectId?: string) => setConversations((l) => l.map((c) => (c.id === id ? { ...c, projectId } : c))), []);
  const clearAll = useCallback(() => {
    Object.values(ctrls.current).forEach((c) => c.abort());
    setConversations([]);
  }, []);
  const get = useCallback((id: string) => conversations.find((c) => c.id === id), [conversations]);

  const value = useMemo(
    () => ({ conversations, get, create, setResearch, send, regenerate, editRetry, stop, isRunning, rename, togglePin, remove, setFeedback, moveToProject, clearAll }),
    [conversations, get, create, setResearch, send, regenerate, editRetry, stop, isRunning, rename, togglePin, remove, setFeedback, moveToProject, clearAll],
  );
  return <ChatCtx.Provider value={value}>{children}</ChatCtx.Provider>;
}
