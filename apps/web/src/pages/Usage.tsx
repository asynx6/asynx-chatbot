import { useQuery } from "@tanstack/react-query";
import { ChartColumn } from "lucide-react";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, Spinner } from "@/components/ui/Controls";

interface Row {
  provider: string; model: string; requests: number; failures: number;
  inputTokens: number | null; outputTokens: number | null; averageLatencyMs: number;
  averageFirstTokenMs: number | null; cachedTokens: number | null; reasoningTokens: number | null;
  estimatedCostUsd: number | null; pricedRequests: number;
}

export function Usage() {
  const { t, error, language } = useI18n();
  const query = useQuery({ queryKey: ["usage"], queryFn: () => api<Row[]>("/api/usage"), staleTime: 0 });
  const number = (value: number | null) => (value === null ? "-" : value.toLocaleString(language));
  const columns = [t.usage.provider, t.usage.model, t.usage.requests, t.usage.failures, t.usage.input, t.usage.output, t.usage.cached,
    t.usage.reasoning, t.usage.firstToken, t.usage.latency, t.usage.cost];
  return (
    <>
      <PageHeader title={t.usage.title} />
      <PageBody wide>
        <p className="mb-5 max-w-2xl text-[13px] text-muted">{t.usage.note}</p>
        {query.isPending && <Spinner />}
        {query.error && <p className="text-danger">{error(query.error)}</p>}
        {query.data?.length === 0 && <EmptyState icon={ChartColumn} title={t.usage.empty} />}
        {Boolean(query.data?.length) && (
          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-border bg-surface-2 text-xs text-muted">
                <tr>{columns.map((c) => <th key={c} className="px-3 py-2 font-medium">{c}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {query.data?.map((row) => {
                  const cells = [row.provider, row.model, number(row.requests), number(row.failures), number(row.inputTokens), number(row.outputTokens),
                    number(row.cachedTokens), number(row.reasoningTokens),
                    row.averageFirstTokenMs === null ? "-" : `${(row.averageFirstTokenMs / 1000).toFixed(1)} s`,
                    `${(row.averageLatencyMs / 1000).toFixed(1)} s`,
                    row.estimatedCostUsd === null ? "-" : `≈ $${row.estimatedCostUsd.toFixed(4)} (${t.usage.priced(row.pricedRequests, row.requests)})`];
                  return <tr key={`${row.provider}/${row.model}`}>{cells.map((cell, i) => <td key={i} className="px-3 py-2">{cell}</td>)}</tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </>
  );
}
