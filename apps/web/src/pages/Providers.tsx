import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { Provider, ProviderInput, ProviderKind } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

const DEFAULT_URL: Record<ProviderKind, string> = { openai: "https://api.openai.com/v1", anthropic: "https://api.anthropic.com/v1" };
const blank = (): ProviderInput & { id?: string } => ({ name: "", kind: "openai", baseUrl: DEFAULT_URL.openai, apiKey: "", defaultModel: "" });

export function Providers() {
  const { t, error } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["providers"], queryFn: () => api<Provider[]>("/api/providers") });
  const [form, setForm] = useState(blank);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => {
    queryClient.removeQueries({ queryKey: ["models"] });
    return queryClient.invalidateQueries({ queryKey: ["providers"] });
  };
  const attempt = async (action: () => Promise<string>) => {
    setStatus(null);
    try {
      setStatus({ ok: true, text: await action() });
    } catch (e) {
      setStatus({ ok: false, text: error(e) });
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { id, ...body } = form;
    void attempt(async () => {
      await api(id ? `/api/providers/${id}` : "/api/providers", id ? "PUT" : "POST", body);
      setForm(blank());
      await refresh();
      return t.common.saved;
    });
  };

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
              <button type="button" className="ghost small" onClick={() => setForm({ ...p, apiKey: "" })}>{t.common.edit}</button>
              <button type="button" className="ghost small" onClick={() => {
                if (confirm(t.providers.confirmDelete)) void attempt(async () => { await api(`/api/providers/${p.id}`, "DELETE"); await refresh(); return t.common.saved; });
              }}>{t.common.delete}</button>
            </div>
          </li>
        ))}
      </ul>

      <form className="card form" onSubmit={submit}>
        <h2>{form.id ? t.providers.edit : t.providers.add}</h2>
        <label>{t.providers.name}<input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>{t.providers.type}
          <select value={form.kind} onChange={(e) => {
            const kind = e.target.value as ProviderKind;
            setForm({ ...form, kind, baseUrl: form.baseUrl === DEFAULT_URL[form.kind] ? DEFAULT_URL[kind] : form.baseUrl });
          }}>
            <option value="openai">{t.providers.openai}</option>
            <option value="anthropic">{t.providers.anthropic}</option>
          </select>
        </label>
        <label>{t.providers.baseUrl}<input required type="url" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} /></label>
        <label>{t.providers.apiKey}
          <input type="password" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          <small className="muted">{form.id ? t.providers.keepKey : t.providers.keyNote}</small>
        </label>
        <label>{t.providers.defaultModel}<input value={form.defaultModel} onChange={(e) => setForm({ ...form, defaultModel: e.target.value })} /></label>
        <div className="row">
          <button type="submit">{t.common.save}</button>
          {form.id && <button type="button" className="ghost" onClick={() => setForm(blank())}>{t.common.cancel}</button>}
        </div>
      </form>
    </div>
  );
}
