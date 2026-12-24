import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError, server } from "@/lib/api";
import { useSettings } from "@/lib/settings";
import { navigate, useRoute } from "@/lib/router";
import type { ResearchMode } from "@/lib/types";
import { HistoryList } from "./research/HistoryList";
import { RunView } from "./research/RunView";
import { MODE_LABEL, modelPayload } from "./research/helpers";

const MODES: ResearchMode[] = ["quick", "deep", "max"];

export function ResearchPage() {
  const route = useRoute();
  if (route.param) return <RunView id={route.param} />;
  return <ResearchHome />;
}

interface Clarify { questions: string[]; answers: string[] }

function ResearchHome() {
  const { settings } = useSettings();
  const { toast } = useToast();
  const live = server.webSearch;
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<ResearchMode>("quick");
  const [clarify, setClarify] = useState<Clarify | null>(null);
  const [busy, setBusy] = useState(false);

  const begin = async (query: string) => {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/api/research", "POST", { query, mode, ...modelPayload(settings) });
      setQ("");
      setClarify(null);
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

  const submit = async () => {
    if (!live || !q.trim() || busy || clarify) return;
    if (!("model" in modelPayload(settings))) return begin(q.trim());
    // A clearer question is worth one short wait; if it fails, the research starts anyway.
    setBusy(true);
    let questions: string[] = [];
    try {
      const reply = await api<{ questions: string[] }>("/api/research/clarify", "POST", { query: q.trim(), mode, ...modelPayload(settings) });
      questions = reply.questions;
    } catch {
      // optional: the research starts anyway
    }
    setBusy(false);
    if (questions.length) setClarify({ questions, answers: questions.map(() => "") });
    else await begin(q.trim());
  };

  const withAnswers = () => {
    const lines = clarify!.questions.flatMap((question, i) => {
      const answer = clarify!.answers[i]?.trim();
      return answer ? [`- ${question} ${answer}`] : [];
    });
    return lines.length ? `${q.trim()}\n\nClarifications from me:\n${lines.join("\n")}` : q.trim();
  };

  return (
    <>
      <PageHeader title="Web research" subtitle="Sources, citations, and verified reports" />
      <PageBody>
        <form onSubmit={(e) => (e.preventDefault(), void submit())} className="mb-7">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5 shadow-md transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[var(--ring),var(--shadow-md)]">
            <Search size={17} className="ml-2.5 shrink-0 text-subtle" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do you want to research?" aria-label="Research question" className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            <select value={mode} onChange={(e) => setMode(e.target.value as ResearchMode)} aria-label="Research depth" className="h-9 shrink-0 cursor-pointer rounded-lg bg-transparent px-1.5 text-xs text-muted outline-none hover:text-text">
              {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
            <Button type="submit" variant="primary" icon={ArrowRight} disabled={!live || !q.trim() || busy}>Research</Button>
          </div>
          <p className="mt-2 text-xs text-subtle">
            {live ? "Research runs in the background on the server." : "Web search is turned off on this server."}
          </p>
        </form>
        {clarify && (
          <div className="mb-7 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <p className="text-[13px] font-medium">A few questions first</p>
            <p className="mt-0.5 text-xs text-subtle">Answers help the lead researcher; empty ones are fine.</p>
            <div className="mt-3 space-y-3">
              {clarify.questions.map((question, i) => (
                <label key={question} className="block">
                  <span className="mb-1 block text-xs text-muted">{question}</span>
                  <input
                    value={clarify.answers[i] ?? ""}
                    onChange={(e) => setClarify({ ...clarify, answers: clarify.answers.map((a, j) => (j === i ? e.target.value : a)) })}
                    aria-label={question}
                    className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] outline-none focus:border-accent"
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" icon={ArrowRight} disabled={busy} onClick={() => void begin(withAnswers())}>Start research</Button>
              <Button disabled={busy} onClick={() => { setClarify(null); void begin(q.trim()); }}>Skip</Button>
            </div>
          </div>
        )}
        <HistoryList />
      </PageBody>
    </>
  );
}
