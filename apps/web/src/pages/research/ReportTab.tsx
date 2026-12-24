import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Markdown } from "@/components/chat/Markdown";
import type { ResearchClaim, ResearchSource } from "@/lib/types";

interface Section { title: string; body: string }

/** Splits the report on its top-level "## " headings; text before the first heading becomes an untitled section. */
export function splitReport(report: string): Section[] {
  const lines = report.split("\n");
  const sections: Section[] = [];
  let title = "";
  let body: string[] = [];
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (body.join("\n").trim() || title) sections.push({ title, body: body.join("\n").trim() });
      title = heading[1]!;
      body = [];
    } else body.push(line);
  }
  if (body.join("\n").trim() || title) sections.push({ title, body: body.join("\n").trim() });
  return sections.filter((s, i) => i === 0 ? s.body || s.title : true);
}

export function ReportTab({ report, sources, claims, running }: { report: string; sources: ResearchSource[]; claims: ResearchClaim[]; running: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const sections = useMemo(() => splitReport(report), [report]);
  const known = useMemo(() => new Set(sources.map((s) => s.n)), [sources]);
  const linked = (body: string) => body.replace(/\[(\d+)\]/g, (_all, raw: string) => (known.has(Number(raw)) ? `[[${raw}]](#cite-${raw})` : ""));
  const source = active === null ? undefined : sources.find((s) => s.n === active);
  const quotes = active === null ? [] : claims.filter((c) => c.sourceN === active);

  if (!report) {
    return <p className="py-6 text-sm text-muted">{running ? "The report appears here as soon as the writer starts." : "This run has no report."}</p>;
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[190px_1fr]">
      <nav aria-label="Report contents" className="order-2 lg:order-1">
        <div className="lg:sticky lg:top-2">
          <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-muted">Contents</p>
          <ol className="space-y-0.5 text-[13px]">
            {sections.map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => document.getElementById(`report-section-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="w-full truncate rounded px-1.5 py-1 text-left text-muted hover:bg-active hover:text-fg"
                >
                  {s.title || "Intro"}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </nav>
      <div className="order-1 min-w-0 space-y-3 lg:order-2">
        {source && (
          <aside className="rounded-xl border border-border bg-surface p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">[{source.n}] {source.title}</p>
                <p className="truncate text-2xs text-muted">{source.domain}{source.quality !== null ? ` · quality ${source.quality}/5` : ""}</p>
              </div>
              <button type="button" onClick={() => setActive(null)} className="rounded p-1 text-muted hover:bg-active hover:text-fg" aria-label="Close source">
                <X size={14} />
              </button>
            </div>
            {quotes.length ? (
              <ul className="mt-2 space-y-2">
                {quotes.map((c) => (
                  <li key={c.id} className="border-l-2 border-accent/50 pl-2.5">
                    <p className="text-[13px]">{c.claim}</p>
                    <blockquote className="mt-0.5 text-[13px] italic text-muted">“{c.quote}”</blockquote>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[13px] text-muted">The report cites this source. Its quotes are stored with the run’s claims.</p>
            )}
            <a href={source.url} target="_blank" rel="noreferrer noopener" className="mt-2 inline-block truncate text-2xs text-accent-text hover:underline">{source.url}</a>
          </aside>
        )}
        {sections.map((s, i) => (
          <section key={i} id={`report-section-${i}`} className="scroll-mt-4">
            {s.title && <h2 className="mb-1 text-[15px] font-semibold">{s.title}</h2>}
            {s.body && <Markdown onCitation={setActive}>{linked(s.body)}</Markdown>}
          </section>
        ))}
      </div>
    </div>
  );
}
