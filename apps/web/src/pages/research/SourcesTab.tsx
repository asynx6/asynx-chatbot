import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/Controls";
import type { ResearchClaim, ResearchSource } from "@/lib/types";

export function SourcesTab({ sources, claims }: { sources: ResearchSource[]; claims: ResearchClaim[] }) {
  if (!sources.length) return <p className="py-6 text-sm text-muted">No sources were kept for this run.</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border">
      {sources.map((s) => {
        const own = claims.filter((c) => c.sourceN === s.n);
        const single = own.filter((c) => !c.verified).length;
        return (
          <li key={s.n} className="flex items-start gap-3 p-3">
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md bg-active text-2xs font-medium text-muted">{s.n}</span>
            <div className="min-w-0 flex-1">
              <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 text-[13px] font-medium hover:underline">
                <span className="truncate">{s.title || s.domain}</span>
                <ExternalLink size={11} className="shrink-0 text-muted" />
              </a>
              <p className="truncate text-2xs text-muted">
                {s.domain}{s.published ? ` · ${s.published}` : ""}{own.length ? ` · ${own.length} claim${own.length === 1 ? "" : "s"}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {single > 0 && <Badge tone="warning">{single} single-source</Badge>}
              <Badge tone={s.quality === null ? "neutral" : s.quality >= 4 ? "success" : s.quality === 3 ? "accent" : "neutral"}>
                {s.quality === null ? "unrated" : `quality ${s.quality}/5`}
              </Badge>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
