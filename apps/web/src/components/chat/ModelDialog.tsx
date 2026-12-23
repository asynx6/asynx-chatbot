import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Heart } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import type { useModelChoice } from "@/lib/model";
import { recentModels } from "@/lib/recent";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Controls";
import { Dialog } from "@/components/ui/Dialog";

/** Model ID input with suggestions: favorites, then recently used, then everything the provider lists. */
export function ModelDialog({ choice, onError }: { choice: ReturnType<typeof useModelChoice>; onError: (error: unknown) => void }) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { providers, provider, model, setProvider, setModel } = choice;
  const listed = useQuery({
    queryKey: ["models", provider?.id],
    queryFn: () => api<{ models: string[] }>(`/api/providers/${provider!.id}/models`),
    enabled: open && Boolean(provider),
    retry: false,
  });
  const known = provider?.settings.models ?? [];
  const favorites = known.filter((m) => m.favorite).map((m) => m.id);
  const recent = provider ? recentModels(provider.id) : [];
  const options = [...new Set([...favorites, ...recent, ...known.map((m) => m.id), ...(listed.data?.models ?? [])])].slice(0, 100);
  const info = known.find((m) => m.id === model.trim());
  const favorite = favorites.includes(model.trim());
  const facts = info ? [
    info.contextWindow && t.chat.contextWindow(info.contextWindow.toLocaleString(language)),
    info.inputPrice !== undefined && info.outputPrice !== undefined && t.chat.price(info.inputPrice, info.outputPrice),
    info.note,
  ].filter(Boolean) : [];
  const toggleFavorite = () => void api(`/api/providers/${provider!.id}/favorites`, "PATCH", { model: model.trim(), favorite: !favorite })
    .then(() => queryClient.invalidateQueries({ queryKey: ["providers"] }), onError);

  return (
    <>
      <button type="button" aria-label={t.chat.chooseModel} aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="flex h-8 min-w-0 max-w-[220px] items-center gap-1 rounded-md px-2 text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg">
        <span className="truncate">{model || t.chat.chooseModel}</span><ChevronDown size={14} className="shrink-0" aria-hidden />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t.chat.chooseModel} size="md"
        footer={<Button variant="primary" onClick={() => setOpen(false)}>{t.common.done}</Button>}>
        {providers.data?.length === 0 ? (
          <div className="space-y-3 pt-1 text-[13px] text-muted">
            <p>{t.chat.needProvider}</p>
            <Button onClick={() => void navigate("/providers")}>{t.chat.addProvider}</Button>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            <Field label={t.chat.provider}>
              <Select value={provider?.id ?? ""} onChange={(e) => setProvider(e.target.value)}>
                {providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Field label={t.chat.model} className="min-w-0 flex-1">
                <Input value={model} spellCheck={false} onChange={(e) => setModel(e.target.value)} />
              </Field>
              <Button size="lg" disabled={!provider || !model.trim()} aria-pressed={favorite} aria-label={t.chat.favorite} title={t.chat.favorite} onClick={toggleFavorite}>
                <Heart size={15} className={cn(favorite && "text-danger")} fill={favorite ? "currentColor" : "none"} aria-hidden />
              </Button>
            </div>
            {facts.length > 0 && <p className="text-xs text-subtle">{facts.join(" · ")} ({t.chat.unverified})</p>}
            {options.length > 0 && (
              <ul className="max-h-56 overflow-y-auto rounded-lg border border-border p-1">
                {options.map((id) => (
                  <li key={id}>
                    <button type="button" onClick={() => setModel(id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover">
                      <span className="min-w-0 flex-1 truncate">{id}</span>
                      {favorites.includes(id) ? <Heart size={12} className="text-danger" fill="currentColor" aria-hidden /> : recent.includes(id) && <span className="text-2xs text-subtle">{t.chat.recent}</span>}
                      {id === model && <Check size={14} className="text-accent" aria-hidden />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
