import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Provider, ProviderInput } from "../../../../packages/shared/src";
import { ProviderForm } from "../components/ProviderForm";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

export function Providers() {
  const { t, error } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["providers"], queryFn: () => api<Provider[]>("/api/providers") });
  // The version remounts the form, so it starts clean after saving or cancelling.
  const [form, setForm] = useState<{ provider: Provider | null; version: number }>({ provider: null, version: 0 });
  const edit = (provider: Provider | null) => setForm((f) => ({ provider, version: f.version + 1 }));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => {
    queryClient.removeQueries({ queryKey: ["models"] });
    return queryClient.invalidateQueries({ queryKey: ["providers"] });
  };
  const attempt = async (action: () => Promise<string>) => {
    setStatus(null);
    try {
      setStatus({ ok: true, text: await action() });
      return true;
    } catch (e) {
      setStatus({ ok: false, text: error(e) });
      return false;
    }
  };
  const save = (body: ProviderInput) => attempt(async () => {
    const id = form.provider?.id;
    await api(id ? `/api/providers/${id}` : "/api/providers", id ? "PUT" : "POST", body);
    await refresh();
    return t.common.saved;
  });

  return (
    <div className="page">
      <h1>{t.providers.title}</h1>
      {status && <p className={status.ok ? "success" : "error"} role="status">{status.text}</p>}
      {query.isPending && <p className="muted">{t.common.loading}</p>}
      {query.error && <p className="error">{error(query.error)}</p>}
      {query.data?.length === 0 && <p className="muted">{t.providers.empty}</p>}
      <ul className="list">
        {query.data?.map((p) => (
          <li key={p.id} className="card">
            <strong>{p.name}</strong>
            <span className="muted">{p.baseUrl} · {p.keyHint || t.providers.noKey}</span>
            <div className="row">
              <button type="button" className="ghost small" onClick={() => void attempt(async () =>
                t.providers.ok((await api<{ models: string[] }>(`/api/providers/${p.id}/models`)).models.length))}>{t.providers.test}</button>
              <button type="button" className="ghost small" onClick={() => edit(p)}>{t.common.edit}</button>
              <button type="button" className="ghost small" onClick={() => {
                if (confirm(t.providers.confirmDelete)) void attempt(async () => { await api(`/api/providers/${p.id}`, "DELETE"); await refresh(); return t.common.saved; });
              }}>{t.common.delete}</button>
            </div>
          </li>
        ))}
      </ul>

      <ProviderForm key={form.version} initial={form.provider} onSave={save} onCancel={() => edit(null)} />
    </div>
  );
}
