import { BrandMark } from "@/components/Brand";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, Bot, Code, Download, FileSearch, FolderKanban, Globe, Lightbulb, PenLine, Table2, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Composer } from "@/components/chat/Composer";
import { MessageView } from "@/components/chat/MessageView";
import { IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Controls";
import { useChat } from "@/lib/chat";
import { useWorkspace } from "@/lib/workspace";
import { useSettings } from "@/lib/settings";
import { navigate, useRoute } from "@/lib/router";
import { conversationToMarkdown, download } from "@/lib/format";
import { ease, stagger } from "@/lib/motion";
import type { AttachmentMeta } from "@/lib/types";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";

const SUGGESTIONS: { icon: LucideIcon; title: string; prompt: string }[] = [
  { icon: Code, title: "Write a typed utility", prompt: "Write a TypeScript function that runs async tasks with a concurrency limit" },
  { icon: Table2, title: "Compare two options", prompt: "Compare managed and self-hosted databases in a table" },
  { icon: Lightbulb, title: "Break down a decision", prompt: "Help me think through whether to build or buy an internal tool" },
  { icon: PenLine, title: "Draft a plan", prompt: "Plan a two-week migration from REST to GraphQL" },
];

function Hero({ onPick }: { onPick: (p: string) => void }) {
  const { settings } = useSettings();
  const hour = new Date().getHours();
  const greet = hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = settings.displayName && settings.displayName !== "You" ? `, ${settings.displayName}` : "";
  const caps: { icon: LucideIcon; label: string; run: () => void }[] = [
    { icon: Globe, label: "Research the web", run: () => navigate("/research") },
    { icon: Bot, label: "Run an agent", run: () => navigate("/agents") },
    { icon: FileSearch, label: "Analyze files", run: () => navigate("/files") },
    { icon: FolderKanban, label: "Open projects", run: () => navigate("/projects") },
  ];
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-8 sm:py-12">
      <motion.div variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }} className="mb-8 text-center sm:mb-10">
        <BrandMark className="mx-auto h-24 w-24" />
        <p className="mb-5 text-[11px] font-medium uppercase tracking-[0.28em] text-subtle">Intelligence. In Action.</p>
        <h2 className="text-[26px] font-semibold leading-tight tracking-tight sm:text-3xl">
          {greet}
          {name}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-[15px] text-muted">Ask anything, attach files, or hand a task to an agent. Everything stays in your workspace.</p>
      </motion.div>

      <motion.div variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <motion.button
            key={s.title}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.99 }}
            onClick={() => onPick(s.prompt)}
            className="group flex items-start gap-3 rounded-lg border border-border bg-surface px-3.5 py-3 text-left shadow-xs transition-colors hover:border-border-strong hover:bg-surface-2"
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-active text-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent-text">
              <s.icon size={15} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">{s.title}</span>
              <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{s.prompt}</span>
            </span>
          </motion.button>
        ))}
      </motion.div>

      <motion.div variants={{ hidden: { opacity: 0 }, show: { opacity: 1 } }} className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
        {caps.map((c) => (
          <button key={c.label} onClick={c.run} className="flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-fg">
            <c.icon size={13} aria-hidden /> {c.label}
          </button>
        ))}
      </motion.div>
    </motion.div>
  );
}

export function ChatPage() {
  const route = useRoute();
  const chat = useChat();
  const { projects } = useWorkspace();
  const { toast } = useToast();
  const convId = route.section === "chat" ? route.param : undefined;
  const conv = convId ? chat.get(convId) : undefined;
  const running = conv ? chat.isRunning(conv.id) : false;
  const project = projects.find((p) => p.id === (conv?.projectId ?? route.query.get("project")));

  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const [research, setResearch] = useState<{ id: string; title: string; question: string; status: string }[] | null>(null);

  useEffect(() => {
    let live = true;
    api<{ runs: { id: string; title: string; question: string; status: string }[] }>("/api/research")
      .then((r) => live && setResearch(r.runs))
      .catch(() => live && setResearch([]));
    return () => { live = false; };
  }, [convId]);
  const researchIds = conv?.researchIds ?? [];
  const researchChips = researchIds.map((rid) => {
    const found = research?.find((r) => r.id === rid);
    return { id: rid, label: found ? found.title || found.question : "Research", missing: research !== null && !found };
  });
  const researchOptions = (research ?? [])
    .filter((r) => r.status === "done" && !researchIds.includes(r.id))
    .map((r) => ({ id: r.id, label: (r.title || r.question).slice(0, 60) }));
  const setResearchIds = (ids: string[]) => {
    if (conv) chat.setResearch(conv.id, ids);
  };

  // missing conversation (e.g. deleted) → fall back to the new-chat screen
  useEffect(() => {
    if (convId && !conv) navigate("/");
  }, [convId, conv]);

  const toBottom = useCallback((smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  useLayoutEffect(() => {
    stick.current = true;
    toBottom();
  }, [convId, toBottom]);

  const lastLen = conv?.messages.at(-1)?.content.length;
  const count = conv?.messages.length;
  useLayoutEffect(() => {
    if (stick.current) toBottom();
  }, [lastLen, count, toBottom, conv?.messages.at(-1)?.steps?.length, conv?.messages.at(-1)?.status]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = near;
    setAway(!near);
  };

  const send = (text: string, atts: AttachmentMeta[] = []) => {
    let id = conv?.id;
    if (!id) {
      id = chat.create(route.query.get("project") ?? undefined);
      navigate(`/chat/${id}`);
    }
    stick.current = true;
    chat.send(id, text, atts);
  };

  const empty = !conv || conv.messages.length === 0;

  return (
    <>
      <PageHeader
        title={conv?.title ?? "New chat"}
        actions={
          <>
            {project && <Badge tone="accent" icon={FolderKanban} className="hidden sm:inline-flex">{project.name}</Badge>}
            {conv && conv.messages.length > 0 && (
              <IconButton
                icon={Download}
                label="Export as Markdown"
                onClick={() => {
                  download(`${conv.title.replace(/[^\w-]+/g, "-")}.md`, conversationToMarkdown(conv));
                  toast({ title: "Conversation exported" });
                }}
              />
            )}
          </>
        }
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={scroller} onScroll={onScroll} className="flex min-h-0 flex-1 flex-col overflow-y-auto" role="log" aria-label="Conversation">
          {empty ? (
            <Hero onPick={(p) => send(p)} />
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 pb-8 pt-6 sm:gap-8">
              {conv.messages.map((m, i) => (
                <MessageView
                  key={m.id}
                  m={m}
                  isLast={i === conv.messages.length - 1}
                  busy={running}
                  onRegenerate={(id) => chat.regenerate(conv.id, id)}
                  onEdit={(id, text) => chat.editRetry(conv.id, id, text)}
                  onFeedback={(id, fb) => chat.setFeedback(conv.id, id, fb)}
                />
              ))}
            </div>
          )}
        </div>

        <AnimatePresence>
          {away && !empty && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.18, ease: ease.out }} className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center">
              <IconButton
                icon={ArrowDown}
                label="Scroll to latest"
                variant="secondary"
                className="pointer-events-auto rounded-full shadow-md"
                onClick={() => {
                  stick.current = true;
                  toBottom(true);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <div className="safe-bottom shrink-0 bg-gradient-to-t from-bg from-70% to-transparent px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
          <div className="mx-auto w-full max-w-3xl">
            <Composer
              onSend={send}
              onStop={() => conv && chat.stop(conv.id)}
              running={running}
              research={researchChips}
              researchOptions={researchOptions}
              onAttachResearch={(rid) => setResearchIds([...researchIds, rid])}
              onDetachResearch={(rid) => setResearchIds(researchIds.filter((x) => x !== rid))}
            />
          </div>
        </div>
      </div>
    </>
  );
}
