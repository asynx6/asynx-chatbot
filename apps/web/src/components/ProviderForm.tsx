import { useState, type FormEvent } from "react";
import type { ModelInfo, Provider, ProviderInput, ProviderKind, ProviderSettings } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";

const DEFAULT_URL: Record<ProviderKind, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
};

const PARAMETERS = [
  ["temperature", 0, 2, 0.1], ["topP", 0, 1, 0.05], ["maxOutputTokens", 1, 1_000_000, 1],
  ["frequencyPenalty", -2, 2, 0.1], ["presencePenalty", -2, 2, 0.1],
] as const;

const DEFAULTS: ProviderSettings = { timeoutSeconds: 600, retries: 2, stream: true, vision: true, tools: true, fallbackModels: [], models: [] };

const optional = (value: string) => (value === "" ? undefined : Number(value));

/** `Name: value` per line. */
function parseHeaders(text: string): Record<string, string> {
  return Object.fromEntries(text.split("\n").filter((line) => line.trim()).map((line) => {
    const colon = line.indexOf(":");
    return [line.slice(0, colon < 0 ? undefined : colon).trim(), colon < 0 ? "" : line.slice(colon + 1).trim()];
  }));
}

export function ProviderForm({ initial, onSave, onCancel }: { initial: Provider | null; onSave: (body: ProviderInput) => Promise<boolean>; onCancel: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<ProviderKind>(initial?.kind ?? "openai");
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? DEFAULT_URL.openai);
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(initial?.defaultModel ?? "");
  const [settings, setSettings] = useState<ProviderSettings>(initial?.settings ?? DEFAULTS);
  const [fallback, setFallback] = useState((initial?.settings.fallbackModels ?? []).join(", "));
  const [headers, setHeaders] = useState("");
  const [removeHeaders, setRemoveHeaders] = useState(false);
  const set = <K extends keyof ProviderSettings>(key: K, value: ProviderSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const setModel = (index: number, change: Partial<ModelInfo>) =>
    set("models", settings.models.map((m, i) => (i === index ? { ...m, ...change } : m)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = await onSave({
      name, kind, baseUrl, apiKey, defaultModel,
      settings: {
        ...settings,
        fallbackModels: fallback.split(",").map((m) => m.trim()).filter(Boolean),
        models: settings.models.filter((m) => m.id.trim()),
      },
      ...(removeHeaders ? { headers: {} } : headers.trim() ? { headers: parseHeaders(headers) } : {}),
    });
    if (saved) onCancel();
  };

  return (
    <form className="card form" onSubmit={(e) => void submit(e)}>
      <h2>{initial ? t.providers.edit : t.providers.add}</h2>
      <label>{t.providers.name}<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>{t.providers.type}
        <select value={kind} onChange={(e) => {
          const next = e.target.value as ProviderKind;
          if (baseUrl === DEFAULT_URL[kind]) setBaseUrl(DEFAULT_URL[next]);
          setKind(next);
        }}>
          <option value="openai">{t.providers.openai}</option>
          <option value="anthropic">{t.providers.anthropic}</option>
          <option value="gemini">{t.providers.gemini}</option>
        </select>
      </label>
      <label>{t.providers.baseUrl}<input required type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></label>
      <label>{t.providers.apiKey}
        <input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        <small className="muted">{initial ? t.providers.keepKey : t.providers.keyNote}</small>
      </label>
      <label>{t.providers.defaultModel}<input value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} /></label>

      <details className="section">
        <summary>{t.providers.parameters}</summary>
        <div className="grid">
          {PARAMETERS.filter(([key]) => kind !== "anthropic" || !key.endsWith("Penalty")).map(([key, min, max, step]) => (
            <label key={key}>{t.providers[key]}
              <input type="number" min={min} max={kind === "anthropic" && key === "temperature" ? 1 : max} step={step} placeholder={t.providers.providerDefault}
                value={settings[key] ?? ""} onChange={(e) => set(key, optional(e.target.value))} />
            </label>
          ))}
          {kind === "openai" && (
            <label>{t.providers.reasoningEffort}
              <select value={settings.reasoningEffort ?? ""} onChange={(e) => set("reasoningEffort", (e.target.value || undefined) as ProviderSettings["reasoningEffort"])}>
                <option value="">{t.providers.providerDefault}</option>
                {(["low", "medium", "high"] as const).map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          )}
          <label>{t.providers.timeout}<input type="number" required min={5} max={900} value={settings.timeoutSeconds} onChange={(e) => set("timeoutSeconds", Number(e.target.value))} /></label>
          <label>{t.providers.retries}<input type="number" required min={0} max={5} value={settings.retries} onChange={(e) => set("retries", Number(e.target.value))} /></label>
        </div>
        {(["stream", "vision", "tools"] as const).map((key) => (
          <label key={key} className="check"><input type="checkbox" checked={settings[key]} onChange={(e) => set(key, e.target.checked)} /> {t.providers[key]}</label>
        ))}
        <label>{t.providers.fallback}<input value={fallback} placeholder="model-a, model-b" onChange={(e) => setFallback(e.target.value)} />
          <small className="muted">{t.providers.fallbackHint}</small>
        </label>
        <label>{t.providers.headers}
          <textarea rows={2} value={headers} disabled={removeHeaders} placeholder="HTTP-Referer: https://example.com" spellCheck={false} onChange={(e) => setHeaders(e.target.value)} />
          <small className="muted">{initial?.headerNames.length ? t.providers.storedHeaders(initial.headerNames.join(", ")) : t.providers.headersHint}</small>
        </label>
        {Boolean(initial?.headerNames.length) && (
          <label className="check"><input type="checkbox" checked={removeHeaders} onChange={(e) => setRemoveHeaders(e.target.checked)} /> {t.providers.removeHeaders}</label>
        )}
      </details>

      <details className="section">
        <summary>{t.providers.models} ({settings.models.length})</summary>
        <p className="muted">{t.providers.modelsHint}</p>
        {settings.models.map((model, index) => (
          <fieldset key={index} className="grid">
            <label>{t.providers.modelId}<input required maxLength={200} value={model.id} onChange={(e) => setModel(index, { id: e.target.value })} /></label>
            <label>{t.providers.note}<input maxLength={200} value={model.note} onChange={(e) => setModel(index, { note: e.target.value })} /></label>
            {(["contextWindow", "inputPrice", "outputPrice"] as const).map((key) => (
              <label key={key}>{t.providers[key]}
                <input type="number" min={0} step={key === "contextWindow" ? 1 : "any"} value={model[key] ?? ""} onChange={(e) => setModel(index, { [key]: optional(e.target.value) })} />
              </label>
            ))}
            <label className="check"><input type="checkbox" checked={model.favorite} onChange={(e) => setModel(index, { favorite: e.target.checked })} /> {t.providers.favorite}</label>
            <button type="button" className="ghost small" onClick={() => set("models", settings.models.filter((_, i) => i !== index))}>{t.common.delete}</button>
          </fieldset>
        ))}
        <button type="button" className="ghost small" disabled={settings.models.length >= 50}
          onClick={() => set("models", [...settings.models, { id: "", favorite: false, note: "" }])}>{t.providers.addModel}</button>
      </details>

      <div className="row">
        <button type="submit">{t.common.save}</button>
        {initial && <button type="button" className="ghost" onClick={onCancel}>{t.common.cancel}</button>}
      </div>
    </form>
  );
}
