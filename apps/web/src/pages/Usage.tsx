import { useQuery } from "@tanstack/react-query";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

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
  return (
    <div className="page">
      <h1>{t.usage.title}</h1>
      <p className="muted">{t.usage.note}</p>
      {query.isPending && <p className="muted">{t.common.loading}</p>}
      {query.error && <p className="error">{error(query.error)}</p>}
      {query.data?.length === 0 && <p className="muted">{t.usage.empty}</p>}
      {Boolean(query.data?.length) && (
        <div className="table-scroll">
          <table>
            <thead><tr><th>{t.usage.provider}</th><th>{t.usage.model}</th><th>{t.usage.requests}</th><th>{t.usage.failures}</th>
              <th>{t.usage.input}</th><th>{t.usage.output}</th><th>{t.usage.latency}</th><th>{t.usage.firstToken}</th><th>{t.usage.cached}</th><th>{t.usage.reasoning}</th><th>{t.usage.cost}</th></tr></thead>
            <tbody>
              {query.data!.map((row) => (
                <tr key={`${row.provider}/${row.model}`}>
                  <td>{row.provider}</td><td>{row.model}</td><td>{number(row.requests)}</td><td>{number(row.failures)}</td>
                  <td>{number(row.inputTokens)}</td><td>{number(row.outputTokens)}</td><td>{number(row.averageLatencyMs)} ms</td>
                  <td>{row.averageFirstTokenMs === null ? "-" : `${number(row.averageFirstTokenMs)} ms`}</td>
                  <td>{number(row.cachedTokens)}</td><td>{number(row.reasoningTokens)}</td>
                  <td>{row.estimatedCostUsd === null ? "-"
                    : `≈ $${row.estimatedCostUsd.toFixed(4)} (${t.usage.priced(row.pricedRequests, row.requests)})`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
