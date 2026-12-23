import { useQueryClient } from "@tanstack/react-query";
import { Cpu, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Provider, ProviderInput } from "../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { useProviders } from "@/lib/model";
import { ProviderDialog } from "@/components/ProviderForm";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState, Spinner } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";

export function Providers() {
  const { t, error } = useI18n();
  const queryClient = useQueryClient();
  const query = useProviders();
  const [editing, setEditing] = useState<{ provider: Provider | null } | null>(null);
  const [deleting, setDeleting] = useState<Provider | null>(null);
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
  const save = async (body: ProviderInput) => {
    const id = editing?.provider?.id;
    try {
      await api(id ? `/api/providers/${id}` : "/api/providers", id ? "PUT" : "POST", body);
      await refresh();
      setStatus({ ok: true, text: t.common.saved });
      return null;
    } catch (e) {
      return error(e);
    }
  };

  return (
    <>
      <PageHeader title={t.providers.title} actions={<Button variant="primary" icon={Plus} onClick={() => setEditing({ provider: null })}>{t.providers.add}</Button>} />
      <PageBody>
        {status && <p role="status" className={`mb-4 text-[13px] ${status.ok ? "text-success" : "text-danger"}`}>{status.text}</p>}
        {query.isPending && <Spinner />}
        {query.error && <p className="text-danger">{error(query.error)}</p>}
        {query.data?.length === 0 && <EmptyState icon={Cpu} title={t.providers.empty} />}
        <ul className="space-y-3">
          {query.data?.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-xs">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-active text-muted"><Cpu size={16} aria-hidden /></span>
              <div className="min-w-0 flex-1 basis-40">
                <h2 className="text-[14px] font-semibold">{p.name}</h2>
                <p className="truncate text-xs text-muted">{p.baseUrl} · {p.keyHint || t.providers.noKey}</p>
              </div>
              <Button size="sm" onClick={() => void attempt(async () => t.providers.ok((await api<{ models: string[] }>(`/api/providers/${p.id}/models`)).models.length))}>{t.providers.test}</Button>
              <IconButton size="sm" icon={Pencil} label={t.common.edit} onClick={() => setEditing({ provider: p })} />
              <IconButton size="sm" icon={Trash2} label={t.common.delete} onClick={() => setDeleting(p)} />
            </li>
          ))}
        </ul>
      </PageBody>
      {editing && <ProviderDialog initial={editing.provider} onSave={save} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} danger title={t.common.delete} description={t.providers.confirmDelete} confirmLabel={t.common.delete}
        onConfirm={() => { const id = deleting?.id; void attempt(async () => { await api(`/api/providers/${id}`, "DELETE"); await refresh(); return t.common.saved; }); }} />
    </>
  );
}
