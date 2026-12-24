import { useEffect, useState } from "react";
import { ArrowLeft, BookMarked, Check, ExternalLink, FileSearch, RotateCcw, Trash2, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Skeleton, Spinner } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Markdown } from "@/components/chat/Markdown";
import { api, ApiError, streamGet } from "@/lib/api";
import { useChat } from "@/lib/chat";
import { useSettings } from "@/lib/settings";
import { navigate } from "@/lib/router";
import type { ResearchRun, ResearchStreamEvent } from "@/lib/types";
import { MODE_LABEL, STATUS, modelPayload, when } from "./helpers";

type LiveSource = { id: number; title: string; url: string; domain: string; snippet: string };

/** One research run: live progress while it works, then the report with its sources. */
export function RunView({ id }: { id: string }) {
  const { settings } = useSettings();
  const { toast } = useToast();
  const chat = useChat();
  const [run, setRun] = useState<ResearchRun | null>(null);
  const [missing, setMissing] = useState(false);
  const [status, setStatus] = useState("");
  const [streamed, setStreamed] = useState("");
  const [liveSources, setLiveSources] = useState<LiveSource[]>([]);
  const [failure, setFailure] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let last = 0;
    setRun(null);
    setMissing(false);
    setStatus("");
    setStreamed("");
    setLiveSources([]);
    setFailure("");
    const sleep = (ms: number) => new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, ms);
      abort.signal.addEventListener("abort", () => (window.clearTimeout(timer), resolve()), { once: true });
    });
    const fetchRun = async () => {
      try {
        return await api<ResearchRun>(`/api/research/${id}`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) setMissing(true);
        return null;
      }
    };
    const follow = async () => {
      while (!abort.signal.aborted) {
        let done = false;
        try {
          await streamGet<ResearchStreamEvent>(`/api/research/${id}/events?after=${last}`, abort.signal, (event) => {
            if (event.seq && event.seq > last) last = event.seq;
            if (event.type === "status") setStatus(event.message ?? "");
            else if (event.type === "sources") setLiveSources(event.sources ?? []);
            else if (event.type === "text") setStreamed((text) => text + (event.delta ?? ""));
            else if (event.type === "error") setFailure(event.message ?? "The research failed.");
            else if (event.type === "done") done = true;
          });
        } catch {
          if (abort.signal.aborted) return;
        }
        if (abort.signal.aborted) return;
        const fresh = await fetchRun();
        if (abort.signal.aborted) return;
        if (fresh && fresh.status !== "running") {
          setRun(fresh);
          return;
        }
        // The stream ended without a final event (server restart, dropped connection): listen again.
        if (done) return;
        await sleep(1500);
      }
    };
    void (async () => {
      const fresh = await fetchRun();
      if (abort.signal.aborted || !fresh) return;
      setRun(fresh);
      if (fresh.status === "running") await follow();
    })();
    return () => abort.abort();
  }, [id]);

  const cancel = async () => {
    try {
      await api(`/api/research/${id}/cancel`, "POST", {});
    } catch {
      toast({ title: "Could not cancel the research", kind: "error" });
    }
  };

  const remove = async () => {
    try {
      await api(`/api/research/${id}`, "DELETE");
      toast({ title: "Research deleted" });
      navigate("/research");
    } catch {
      toast({ title: "Could not delete the research", kind: "error" });
    }
  };

  const rerun = async () => {
    if (!run || starting) return;
    setStarting(true);
    try {
      const { id: next } = await api<{ id: string }>("/api/research", "POST", { query: run.question, mode: run.mode, ...modelPayload(settings) });
      navigate(`/research/${next}`);
    } catch (error) {
      toast({
        title: "Could not start the research",
        description: error instanceof ApiError && error.code === "research_busy" ? "Two runs are already in progress. Wait for one to finish." : undefined,
        kind: "error",
      });
    } finally {
      setStarting(false);
    }
  };

  const continueInChat = () => {
    if (!run) return;
    const chatId = chat.create();
    navigate(`/chat/${chatId}`);
    chat.send(chatId, `Using my research on "${run.title || run.question}", help me decide on next steps.`);
  };

  const back = <IconButton icon={ArrowLeft} label="All research" onClick={() => navigate("/research")} />;

  if (missing)
    return (
      <>
        <PageHeader title="Research not found" leading={back} />
        <EmptyState icon={FileSearch} title="This research no longer exists" description="It may have been deleted." action={<Button onClick={() => navigate("/research")}>Back to research</Button>} />
      </>
    );

  if (!run)
    return (
      <>
        <PageHeader title="Research" leading={back} />
        <PageBody>
          <div className="space-y-3 rounded-xl border border-border bg-surface p-5 shadow-xs">
            <Skeleton className="h-5 w-2/5" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        </PageBody>
      </>
    );

  const running = run.status === "running";
  const meta = STATUS[running ? "running" : run.status];
  const sources = running
    ? liveSources.map((s) => ({ n: s.id, title: s.title, url: s.url, domain: s.domain, snippet: s.snippet as string | undefined }))
    : run.sources.map((s) => ({ n: s.n, title: s.title, url: s.url, domain: s.domain, snippet: undefined as string | undefined }));
  const report = running ? streamed : run.report ?? "";

  return (
    <>
      <PageHeader
        title={run.title || "Research"}
        subtitle={run.question}
        leading={back}
        actions={
          <>
            {running ? (
              <Button icon={X} onClick={() => void cancel()}>Cancel</Button>
            ) : run.status === "done" ? (
              <Button variant="primary" icon={BookMarked} onClick={continueInChat}>Continue in chat</Button>
            ) : (
              <Button variant="primary" icon={RotateCcw} disabled={starting} onClick={() => void rerun()}>Run again</Button>
            )}
            <IconButton icon={Trash2} label="Delete research" onClick={() => setConfirmDelete(true)} />
          </>
        }
      />
      <PageBody>
        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-subtle">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <span>{MODE_LABEL[run.mode]}</span>
          <span aria-hidden>·</span>
          <span>{when(run.createdAt)}</span>
          {run.inputTokens + run.outputTokens > 0 && (
            <>
              <span aria-hidden>·</span>
              <span>{run.inputTokens + run.outputTokens} tokens</span>
            </>
          )}
        </div>

        {(failure || run.error) && (
          <div role="alert" className="mb-5 rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-[13px] text-danger">
            {failure || run.error}
          </div>
        )}

        {run.status === "cancelled" && (
          <p className="mb-5 text-[13px] text-muted">This research was cancelled before it finished.</p>
        )}
        {run.status === "interrupted" && (
          <p className="mb-5 text-[13px] text-muted">The server restarted while this research was running. Start it again to get the report.</p>
        )}

        {running && (
          <div className="mb-5 flex items-center gap-2 text-[13px] text-muted" role="status">
            <Spinner size={13} />
            <span className="min-w-0 truncate">{status || "Starting…"}</span>
          </div>
        )}

        {run.status !== "cancelled" && run.status !== "interrupted" && (
          <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
            <div className="order-2 min-w-0 lg:order-1">
              {report ? (
                <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
                  <Markdown>{report}</Markdown>
                </div>
              ) : running ? (
                <div className="space-y-2.5 rounded-xl border border-border bg-surface p-5 shadow-xs">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-11/12" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
              ) : run.status === "done" ? (
                <p className="text-[13px] text-muted">This research finished without a written report.</p>
              ) : null}
            </div>
            <aside className="order-1 lg:order-2">
              <div className="mb-3 flex items-center justify-between text-[13px] font-medium text-muted">
                <span>Sources</span>
                <span className="text-xs text-subtle">{sources.length}</span>
              </div>
              {sources.length === 0 ? (
                <p className="text-xs text-subtle">{running ? "No pages yet." : "No sources were kept."}</p>
              ) : (
                <ul className="space-y-2.5">
                  {sources.map((s) => (
                    <li key={s.n}>
                      <a href={s.url} target="_blank" rel="noreferrer noopener" className="group block rounded-lg border border-border bg-surface p-3 transition-colors hover:border-border-strong hover:bg-surface-2">
                        <div className="flex items-center gap-2 text-xs text-subtle">
                          <span className="flex h-[18px] w-[18px] items-center justify-center rounded bg-active text-2xs font-medium text-muted">{s.n}</span>
                          <span className="min-w-0 flex-1 truncate">{s.domain}</span>
                          {running ? <Spinner size={11} /> : <Check size={12} className="text-success" aria-label="Read" />}
                          <ExternalLink size={12} className="opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                        </div>
                        <h3 className="mt-1.5 text-[13px] font-medium leading-snug">{s.title}</h3>
                        {s.snippet && <p className="mt-1 line-clamp-2 text-xs text-muted">{s.snippet}</p>}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        )}
      </PageBody>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
        title="Delete this research?"
        description="The report, its sources and its claims are removed for good."
        confirmLabel="Delete research"
        danger
      />
    </>
  );
}
