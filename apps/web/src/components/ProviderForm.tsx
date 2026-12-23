import { Plus, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { ModelInfo, Provider, ProviderInput, ProviderKind, ProviderSettings } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { Button } from "./ui/Button";
import { Field, Input, Select, Switch, Textarea } from "./ui/Controls";
import { Dialog } from "./ui/Dialog";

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

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="rounded-lg border border-border">
    <summary className="cursor-pointer px-3 py-2.5 text-[13px] font-medium">{title}</summary>
    <div className="space-y-4 border-t border-border p-3">{children}</div>
  </details>
);

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) => (
  <div className="flex items-center justify-between gap-3 text-[13px]"><span>{label}</span><Switch label={label} checked={checked} onChange={onChange} /></div>
);

export function ProviderDialog({ initial, onSave, onClose }: { initial: Provider | null; onSave: (body: ProviderInput) => Promise<string | null>; onClose: () => void }) {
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
  const [failure, setFailure] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const set = <K extends keyof ProviderSettings>(key: K, value: ProviderSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const setModel = (index: number, change: Partial<ModelInfo>) =>
    set("models", settings.models.map((m, i) => (i === index ? { ...m, ...change } : m)));

  const submit = async () => {
    // Invalid fields inside a closed section cannot be focused, so open them first.
    for (const section of form.current!.querySelectorAll("details")) if (section.querySelector(":invalid")) section.open = true;
    if (!form.current!.reportValidity()) return;
    const failed = await onSave({
      name, kind, baseUrl, apiKey, defaultModel,
      settings: {
        ...settings,
        fallbackModels: fallback.split(",").map((m) => m.trim()).filter(Boolean),
        models: settings.models.filter((m) => m.id.trim()),
      },
      ...(removeHeaders ? { headers: {} } : headers.trim() ? { headers: parseHeaders(headers) } : {}),
    });
    setFailure(failed);
    if (!failed) onClose();
  };

  return (
    <Dialog open onClose={onClose} size="xl" title={initial ? t.providers.edit : t.providers.add} footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" onClick={() => void submit()}>{t.common.save}</Button>
      </>
    }>
      <form ref={form} className="space-y-4 pt-1" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.providers.name}><Input data-autofocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t.providers.type}>
            <Select value={kind} onChange={(e) => {
              const next = e.target.value as ProviderKind;
              if (baseUrl === DEFAULT_URL[kind]) setBaseUrl(DEFAULT_URL[next]);
              setKind(next);
            }}>
              <option value="openai">{t.providers.openai}</option>
              <option value="anthropic">{t.providers.anthropic}</option>
              <option value="gemini">{t.providers.gemini}</option>
            </Select>
          </Field>
        </div>
        <Field label={t.providers.baseUrl}><Input required type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></Field>
        <Field label={t.providers.apiKey} hint={initial ? t.providers.keepKey : t.providers.keyNote}>
          <Input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        </Field>
        <Field label={t.providers.defaultModel}><Input value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} /></Field>

        <Section title={t.providers.parameters}>
          <div className="grid gap-3 sm:grid-cols-2">
            {PARAMETERS.filter(([key]) => kind !== "anthropic" || !key.endsWith("Penalty")).map(([key, min, max, step]) => (
              <Field key={key} label={t.providers[key]}>
                <Input type="number" min={min} max={kind === "anthropic" && key === "temperature" ? 1 : max} step={step} placeholder={t.providers.providerDefault}
                  value={settings[key] ?? ""} onChange={(e) => set(key, optional(e.target.value))} />
              </Field>
            ))}
            {kind === "openai" && (
              <Field label={t.providers.reasoningEffort}>
                <Select value={settings.reasoningEffort ?? ""} onChange={(e) => set("reasoningEffort", (e.target.value || undefined) as ProviderSettings["reasoningEffort"])}>
                  <option value="">{t.providers.providerDefault}</option>
                  {(["low", "medium", "high"] as const).map((v) => <option key={v} value={v}>{v}</option>)}
                </Select>
              </Field>
            )}
            <Field label={t.providers.timeout}><Input type="number" required min={5} max={900} value={settings.timeoutSeconds} onChange={(e) => set("timeoutSeconds", Number(e.target.value))} /></Field>
            <Field label={t.providers.retries}><Input type="number" required min={0} max={5} value={settings.retries} onChange={(e) => set("retries", Number(e.target.value))} /></Field>
          </div>
          {(["stream", "vision", "tools"] as const).map((key) => <Toggle key={key} label={t.providers[key]} checked={settings[key]} onChange={(value) => set(key, value)} />)}
          <Field label={t.providers.fallback} hint={t.providers.fallbackHint}><Input value={fallback} placeholder="model-a, model-b" onChange={(e) => setFallback(e.target.value)} /></Field>
          <Field label={t.providers.headers} hint={initial?.headerNames.length ? t.providers.storedHeaders(initial.headerNames.join(", ")) : t.providers.headersHint}>
            <Textarea value={headers} disabled={removeHeaders} placeholder="HTTP-Referer: https://example.com" spellCheck={false} onChange={(e) => setHeaders(e.target.value)} />
          </Field>
          {Boolean(initial?.headerNames.length) && <Toggle label={t.providers.removeHeaders} checked={removeHeaders} onChange={setRemoveHeaders} />}
        </Section>

        <Section title={`${t.providers.models} (${settings.models.length})`}>
          <p className="text-xs text-muted">{t.providers.modelsHint}</p>
          {settings.models.map((model, index) => (
            <div key={index} className="grid gap-3 rounded-lg border border-border bg-surface-2 p-3 sm:grid-cols-2">
              <Field label={t.providers.modelId}><Input required maxLength={200} value={model.id} onChange={(e) => setModel(index, { id: e.target.value })} /></Field>
              <Field label={t.providers.note}><Input maxLength={200} value={model.note} onChange={(e) => setModel(index, { note: e.target.value })} /></Field>
              {(["contextWindow", "inputPrice", "outputPrice"] as const).map((key) => (
                <Field key={key} label={t.providers[key]}>
                  <Input type="number" min={0} step={key === "contextWindow" ? 1 : "any"} value={model[key] ?? ""} onChange={(e) => setModel(index, { [key]: optional(e.target.value) })} />
                </Field>
              ))}
              <Toggle label={t.providers.favorite} checked={model.favorite} onChange={(value) => setModel(index, { favorite: value })} />
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => set("models", settings.models.filter((_, i) => i !== index))}>{t.common.delete}</Button>
            </div>
          ))}
          <Button size="sm" icon={Plus} disabled={settings.models.length >= 50} onClick={() => set("models", [...settings.models, { id: "", favorite: false, note: "" }])}>{t.providers.addModel}</Button>
        </Section>
        {failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>}
      </form>
    </Dialog>
  );
}
