import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, server } from "@/lib/api";
import { useSettings } from "@/lib/settings";
import { navigate, useRoute } from "@/lib/router";
import { HistoryList } from "./research/HistoryList";
import { RunView } from "./research/RunView";
import { modelPayload } from "./research/helpers";

export function ResearchPage() {
  const route = useRoute();
  if (route.param) return <RunView id={route.param} />;
  return <ResearchHome />;
}

function ResearchHome() {
  const { settings } = useSettings();
  const { toast } = useToast();
  const live = server.webSearch;
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (!live || !q.trim() || busy) return;
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/api/research", "POST", { query: q.trim(), ...modelPayload(settings) });
      setQ("");
      navigate(`/research/${id}`);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      toast({
        title: "Could not start the research",
        description: code === "research_busy" ? "Two research runs are already in progress. Wait for one to finish."
          : code === "search_not_configured" ? "Web search is turned off on this server."
          : "Something went wrong. Try again.",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Web research" subtitle="Sources, citations, and verified reports" />
      <PageBody>
        <form onSubmit={(e) => (e.preventDefault(), void start())} className="mb-7">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5 shadow-md transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[var(--ring),var(--shadow-md)]">
            <Search size={17} className="ml-2.5 shrink-0 text-subtle" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do you want to research?" aria-label="Research question" className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            <Button type="submit" variant="primary" icon={ArrowRight} disabled={!live || !q.trim() || busy}>Research</Button>
          </div>
          <p className="mt-2 text-xs text-subtle">
            {live ? "Research runs on the server: close the tab if you like, the report will be waiting in the history." : "Web search is turned off on this server."}
          </p>
        </form>
        <HistoryList />
      </PageBody>
    </>
  );
}
