import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, BookMarked, Check, ExternalLink, FileSearch, Globe, History, Search, Sparkles } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, Skeleton, Spinner } from "@/components/ui/Controls";
import { Markdown } from "@/components/chat/Markdown";
import { useChat } from "@/lib/chat";
import { server, stream as serverStream } from "@/lib/api";
import { listModels, useSettings } from "@/lib/settings";
import { navigate } from "@/lib/router";
import { fadeUp, stagger } from "@/lib/motion";
import { cn } from "@/utils/cn";

interface Source { id: number; title: string; domain: string; url: string; snippet: string }
type Stage = "idle" | "searching" | "reading" | "writing" | "done";

const POOL: Omit<Source, "id">[] = [
  { title: "Official documentation and getting started guide", domain: "developer.mozilla.org", url: "https://developer.mozilla.org/", snippet: "Reference documentation covering the core platform APIs, with examples and browser compatibility data." },
  { title: "Learn the fundamentals step by step", domain: "react.dev", url: "https://react.dev/learn", snippet: "A structured path from first principles to advanced patterns, with interactive examples." },
  { title: "Performance and best practices", domain: "web.dev", url: "https://web.dev/", snippet: "Guidance on measuring and improving quality, with case studies from production sites." },
  { title: "Community discussion and trade-offs", domain: "github.com", url: "https://github.com/", snippet: "Maintainers and users compare approaches, linking benchmarks and migration notes." },
];

const STAGES: { id: Stage; label: string }[] = [
  { id: "searching", label: "Searching" },
  { id: "reading", label: "Reading sources" },
  { id: "writing", label: "Synthesizing" },
];

export function ResearchPage() {
  const chat = useChat();
  const { settings } = useSettings();
  // With a search key on the server the sources and brief are real; otherwise the sample run below is shown.
  const live = server.webSearch;
  const [found, setFound] = useState<Source[]>([]);
  const [brief, setBrief] = useState("");
  const abort = useRef<AbortController | null>(null);
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [read, setRead] = useState(0);
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("asynx.research.recent") || "[]"); } catch { return []; }
  });
  const timers = useRef<number[]>([]);
  useEffect(() => () => (timers.current.forEach(clearTimeout), abort.current?.abort()), []);

  const sources: Source[] = live ? found : POOL.map((s, i) => ({ ...s, id: i + 1 }));
  const research = async (query: string) => {
    const ctrl = (abort.current = new AbortController());
    const model = listModels(settings.providers).find((m) => m.value === settings.model);
    const p = model?.provider.kind === "openai" ? model.provider : undefined;
    setFound([]);
    setBrief("");
    let text = "";
    try {
      await serverStream<{ type: string; sources?: Source[]; delta?: string; message?: string }>(
        "/api/research",
        { query, ...(p?.baseUrl && { provider: { name: p.name, baseUrl: p.baseUrl, apiKey: p.apiKey }, model: model!.id }) },
        ctrl.signal,
        (e) => {
          if (e.type === "sources") {
            setFound(e.sources!);
            setRead(e.sources!.length);
            setStage("writing");
          } else if (e.type === "text") setBrief((text += e.delta));
          else if (e.type === "error") setBrief((text = `## Research failed\n\n${e.message}`));
        },
      );
    } catch {
      if (ctrl.signal.aborted) return;
      setBrief("## Research failed\n\nThe server could not be reached. Try again.");
    }
    setStage("done");
  };
  const go = (query: string) => {
    if (!query.trim() || (stage !== "idle" && stage !== "done")) return;
    timers.current.forEach(clearTimeout);
    setTopic(query.trim());
    setStage("searching");
    setRead(0);
    const next = [query.trim(), ...recent.filter((r) => r !== query.trim())].slice(0, 6);
    setRecent(next);
    localStorage.setItem("asynx.research.recent", JSON.stringify(next));
    if (live) return void research(query.trim());
    const t = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
    t(() => setStage("reading"), 1200);
    sources.forEach((_, i) => t(() => setRead(i + 1), 1500 + i * 650));
    t(() => setStage("writing"), 1500 + sources.length * 650);
    t(() => setStage("done"), 1500 + sources.length * 650 + 1400);
  };

  const summary = live ? brief : `## Summary

Research on **${topic}** points to three consistent themes across the sources [1][2][3].

- **Start from fundamentals.** Official references agree on a small set of core concepts before any tooling choices [1][2].
- **Measure before optimizing.** Performance guidance recommends profiling real usage first and fixing the largest costs [3].
- **Expect trade-offs.** Community threads show that most disagreements come down to team size and constraints [4].

### Open questions

1. Which constraint matters most for your case: time, cost, or risk?
2. Are there existing conventions in your codebase to follow?

*Demo mode: this brief is generated from scripted sample sources, not live search results.*`;

  const active = stage !== "idle" && stage !== "done";
  const stageIndex = STAGES.findIndex((s) => s.id === stage);

  return (
    <>
      <PageHeader title="Web research" subtitle="Sources, citations, and synthesis" actions={live ? undefined : <Badge tone="warning">Demo sources</Badge>} />
      <PageBody>
        <form onSubmit={(e) => (e.preventDefault(), go(q))} className="mb-6">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5 shadow-md transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[var(--ring),var(--shadow-md)]">
            <Search size={17} className="ml-2.5 shrink-0 text-subtle" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do you want to research?" aria-label="Research query" className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            <Button type="submit" variant="primary" icon={ArrowRight} disabled={!q.trim() || active}>Research</Button>
          </div>
          {recent.length > 0 && stage === "idle" && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <History size={13} className="text-subtle" aria-hidden />
              {recent.map((r) => <button type="button" key={r} onClick={() => (setQ(r), go(r))} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted transition-colors hover:bg-hover hover:text-fg">{r}</button>)}
            </div>
          )}
        </form>

        {stage === "idle" ? (
          <EmptyState icon={Globe} title="Start a research session" description={`Enter a question. AsynxChat searches, reads sources, and returns a cited brief.${live ? "" : " This build uses sample sources because no search backend is connected."}`} />
        ) : (
          <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
            <div className="min-w-0 order-2 lg:order-1">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-medium text-muted"><Sparkles size={14} aria-hidden /> Brief</div>
              <AnimatePresence mode="wait" initial={false}>
                {stage === "done" ? (
                  <motion.div key="brief" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                    <div className="rounded-xl border border-border bg-surface p-5 shadow-xs"><Markdown>{summary}</Markdown></div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button icon={BookMarked} onClick={() => { const id = chat.create(); navigate(`/chat/${id}`); chat.send(id, `Using my research on "${topic}", help me decide on next steps.`); }}>Continue in chat</Button>
                      <Button variant="ghost" icon={FileSearch} onClick={() => setStage("idle")}>New search</Button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div key="skel" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-2.5 rounded-xl border border-border bg-surface p-5">
                    <Skeleton className="h-5 w-1/3" /><Skeleton className="h-3.5 w-full" /><Skeleton className="h-3.5 w-11/12" /><Skeleton className="h-3.5 w-4/5" /><Skeleton className="mt-4 h-3.5 w-2/3" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="order-1 lg:order-2">
              <ol className="mb-5 flex items-center gap-2" aria-label="Progress">
                {STAGES.map((s, i) => {
                  const done = stage === "done" || i < stageIndex;
                  const cur = i === stageIndex;
                  return (
                    <li key={s.id} className="flex flex-1 items-center gap-2">
                      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-medium transition-colors", done ? "bg-success-soft text-success" : cur ? "bg-accent-soft text-accent-text" : "bg-active text-subtle")}>
                        {done ? <Check size={11} aria-hidden /> : cur ? <Spinner size={11} /> : i + 1}
                      </span>
                      <span className={cn("hidden text-xs sm:inline lg:hidden xl:inline", cur || done ? "text-fg" : "text-subtle")}>{s.label}</span>
                      {i < STAGES.length - 1 && <span className="h-px flex-1 bg-border" />}
                    </li>
                  );
                })}
              </ol>
              <div className="mb-3 flex items-center justify-between text-[13px] font-medium text-muted"><span>Sources</span><span className="text-xs text-subtle">{read}/{sources.length} read</span></div>
              <motion.ul variants={stagger(0.08)} initial="hidden" animate="show" className="space-y-2.5" key={topic}>
                {sources.map((s) => {
                  const ok = read >= s.id;
                  return (
                    <motion.li key={s.id} variants={fadeUp}>
                      <a href={s.url} target="_blank" rel="noreferrer noopener" className="group block rounded-lg border border-border bg-surface p-3 transition-colors hover:border-border-strong hover:bg-surface-2">
                        <div className="flex items-center gap-2 text-xs text-subtle">
                          <span className="flex h-[18px] w-[18px] items-center justify-center rounded bg-active text-2xs font-medium text-muted">{s.id}</span>
                          <span className="min-w-0 flex-1 truncate">{s.domain}</span>
                          {ok ? <Check size={12} className="text-success" aria-label="Read" /> : <Spinner size={11} />}
                          <ExternalLink size={12} className="opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                        </div>
                        <h3 className="mt-1.5 text-[13px] font-medium leading-snug">{s.title}</h3>
                        <p className="mt-1 line-clamp-2 text-xs text-muted">{s.snippet}</p>
                      </a>
                    </motion.li>
                  );
                })}
              </motion.ul>
            </div>
          </div>
        )}
      </PageBody>
    </>
  );
}
