import { useEffect, useState } from "react";
import { ArrowLeft, BookMarked, FileSearch, RotateCcw, Trash2, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Skeleton, Spinner, Tabs } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, streamGet } from "@/lib/api";
import { useChat } from "@/lib/chat";
import { ExportMenu } from "./ExportMenu";
import { useSettings } from "@/lib/settings";
import { navigate } from "@/lib/router";
import type { ResearchRun, ResearchSource, ResearchStreamEvent } from "@/lib/types";
import { MODE_LABEL, STATUS, modelPayload, when } from "./helpers";
import { ProgressTab } from "./ProgressTab";
import { ReportTab } from "./ReportTab";
import { SourcesTab } from "./SourcesTab";

type LiveSource = { id: number; title: string; url: string; domain: string; snippet: string };
type Tab = "report" | "sources" | "process";

/** One research run: live progress while it works, then the report, sources and process tabs. */
export function RunView({ id }: { id: string }) {
  const { settings } = useSettings();
  const { toast } = useToast();
  const chat = useChat();
  const [run, setRun] = useState<ResearchRun | null>(null);
  const [missing, setMissing] = useState(false);
  const [status, setStatus] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  const [streamed, setStreamed] = useState("");
  const [liveSources, setLiveSources] = useState<LiveSource[]>([]);
  const [failure, setFailure] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [starting, setStarting] = useState(false);
  const [tab, setTab] = useState<Tab>("report");
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let last = 0;
    setRun(null);
    setMissing(false);
    setStatus("");
    setMessages([]);
    setStreamed("");
    setLiveSources([]);
    setFailure("");
    setTab("report");
    setChosen(false);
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
            if (event.type === "status") {
              const message = event.message ?? "";
              setStatus(message);
              setMessages((list) => [...list.slice(-199), message]);
            } else if (event.type === "sources") setLiveSources(event.sources ?? []);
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
    // The report is attached to the conversation but no message is sent for the user.
    const chatId = chat.create(undefined, [run.id]);
    navigate(`/chat/${chatId}`);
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
  const sources: ResearchSource[] = running
    ? liveSources.map((s) => ({ n: s.id, title: s.title, url: s.url, domain: s.domain, quality: null, published: null }))
    : run.sources;
  const report = running ? streamed : run.report ?? "";
  const activeTab: Tab = chosen ? tab : running ? "process" : "report";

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
              <>
                <ExportMenu id={run.id} />
                <Button variant="primary" icon={BookMarked} onClick={continueInChat}>Ask in chat</Button>
              </>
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
          <div className="mb-4 flex items-center gap-2 text-[13px] text-muted" role="status">
            <Spinner size={13} />
            <span className="min-w-0 truncate">{status || "Starting…"}</span>
          </div>
        )}

        {run.status === "cancelled" || run.status === "interrupted" ? (
          <ProgressTab run={run} messages={messages} sources={sources} />
        ) : (
          <>
            <Tabs<Tab>
              value={activeTab}
              onChange={(value) => { setChosen(true); setTab(value); }}
              options={[
                { value: "report", label: "Report" },
                { value: "sources", label: "Sources", count: sources.length },
                { value: "process", label: "Process" },
              ]}
              className="mb-4"
            />
            {activeTab === "report" && (
              <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
                {report ? (
                  <ReportTab report={report} sources={sources} claims={run.claims} running={running} />
                ) : running ? (
                  <div className="space-y-2.5">
                    <Skeleton className="h-5 w-1/3" />
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3.5 w-11/12" />
                    <Skeleton className="h-3.5 w-4/5" />
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">This research finished without a written report.</p>
                )}
              </div>
            )}
            {activeTab === "sources" && <SourcesTab sources={sources} claims={run.claims} />}
            {activeTab === "process" && <ProgressTab run={run} messages={messages} sources={sources} />}
          </>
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
