import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Provider } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { recentModels } from "../lib/recent";

/** Model ID input with suggestions: favorites, then recently used, then everything the provider lists. */
export function ModelPicker({ provider, model, onChange, onError }: {
  provider: Provider | undefined; model: string; onChange: (model: string) => void; onError: (error: unknown) => void;
}) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const listed = useQuery({
    queryKey: ["models", provider?.id],
    queryFn: () => api<{ models: string[] }>(`/api/providers/${provider!.id}/models`),
    enabled: Boolean(provider),
    retry: false,
  });
  const known = provider?.settings.models ?? [];
  const favorites = known.filter((m) => m.favorite).map((m) => m.id);
  const recent = provider ? recentModels(provider.id) : [];
  const options = [...new Set([...favorites, ...recent, ...known.map((m) => m.id), ...(listed.data?.models ?? [])])];
  const info = known.find((m) => m.id === model.trim());
  const favorite = favorites.includes(model.trim());
  const facts = info && [
    info.contextWindow && t.chat.contextWindow(info.contextWindow.toLocaleString(language)),
    info.inputPrice !== undefined && info.outputPrice !== undefined && t.chat.price(info.inputPrice, info.outputPrice),
    info.note,
  ].filter(Boolean);

  return (
    <>
      <input aria-label={t.chat.model} placeholder={t.chat.model} list="models" value={model} spellCheck={false}
        title={facts?.length ? `${facts.join(" · ")} (${t.chat.unverified})` : undefined} onChange={(e) => onChange(e.target.value)} />
      <datalist id="models">
        {options.map((id) => <option key={id} value={id}>{favorites.includes(id) ? "★" : recent.includes(id) ? t.chat.recent : ""}</option>)}
      </datalist>
      <button type="button" className="ghost" disabled={!provider || !model.trim()} aria-pressed={favorite}
        aria-label={t.chat.favorite} title={t.chat.favorite}
        onClick={() => void api(`/api/providers/${provider!.id}/favorites`, "PATCH", { model: model.trim(), favorite: !favorite })
          .then(() => queryClient.invalidateQueries({ queryKey: ["providers"] }), onError)}>{favorite ? "♥" : "♡"}</button>
      {facts && facts.length > 0 && <small className="muted model-facts">{facts.join(" · ")} ({t.chat.unverified})</small>}
    </>
  );
}
