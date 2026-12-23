import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Provider, Settings, ThemePref } from "./types";
import { save, server } from "./api";

const KEY = "asynx.settings.v1";

export const DEFAULT_PROVIDERS: Provider[] = [
  {
    id: "demo",
    name: "Built-in demo",
    kind: "demo",
    baseUrl: "",
    apiKey: "",
    models: "fast, reasoning",
    enabled: true,
    builtin: true,
    hint: "Runs locally in your browser with scripted responses. No API key required.",
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    models: "gpt-4o, gpt-4o-mini",
    enabled: false,
    hint: "OpenAI Chat Completions API.",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    models: "anthropic/claude-3.5-sonnet, google/gemini-2.0-flash-001",
    enabled: false,
    hint: "One key, many models. OpenAI-compatible.",
  },
  {
    id: "ollama",
    name: "Ollama (local)",
    kind: "openai",
    baseUrl: "http://localhost:11434/v1",
    apiKey: "",
    models: "llama3.2",
    enabled: false,
    hint: "Local models. Requires OLLAMA_ORIGINS to allow this origin.",
  },
  {
    id: "custom",
    name: "Custom endpoint",
    kind: "openai",
    baseUrl: "",
    apiKey: "",
    models: "",
    enabled: false,
    hint: "Any OpenAI-compatible /chat/completions endpoint.",
  },
];

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  providers: DEFAULT_PROVIDERS,
  model: "demo::fast",
  mode: "ask",
  webSearch: false,
  temperature: 0.7,
  maxTokens: 2048,
  stream: true,
  systemPrompt: "You are AsynxChat, a precise and thoughtful assistant. Be direct, show your reasoning when it helps, and format answers in clean Markdown.",
  displayName: "You",
  about: "",
  responseStyle: "balanced",
  tools: { webSearch: true, codeExec: true, fileAccess: true, terminal: true },
  permissions: { fileRead: "allow", fileWrite: "ask", network: "ask", terminal: "ask" },
  security: { confirmDelete: true, redactKeysInExport: true },
  notifications: { onComplete: true, onError: true, agentRuns: true },
  sendWithEnter: true,
  sidebarCollapsed: typeof window !== "undefined" ? window.innerWidth < 1024 : false,
};

function load(): Settings {
  try {
    const raw = server.state.settings as Partial<Settings> | undefined;
    if (!raw) return DEFAULT_SETTINGS;
    const merged: Settings = {
      ...DEFAULT_SETTINGS,
      ...raw,
      tools: { ...DEFAULT_SETTINGS.tools, ...raw.tools },
      permissions: { ...DEFAULT_SETTINGS.permissions, ...raw.permissions },
      security: { ...DEFAULT_SETTINGS.security, ...raw.security },
      notifications: { ...DEFAULT_SETTINGS.notifications, ...raw.notifications },
    };
    // make sure every built-in provider exists
    const have = new Set((raw.providers ?? []).map((p: Provider) => p.id));
    merged.providers = [...(raw.providers ?? []), ...DEFAULT_PROVIDERS.filter((p) => !have.has(p.id))];
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface Ctx {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  updateProvider: (id: string, patch: Partial<Provider>) => void;
  setTheme: (t: ThemePref) => void;
  resolvedTheme: "light" | "dark";
  reset: () => void;
}
const SettingsCtx = createContext<Ctx | null>(null);

export function useSettings() {
  const c = useContext(SettingsCtx);
  if (!c) throw new Error("SettingsProvider missing");
  return c;
}

const mq = () => window.matchMedia("(prefers-color-scheme: dark)");

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load);
  const [systemDark, setSystemDark] = useState(() => mq().matches);

  useEffect(() => {
    const m = mq();
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    try {
      // Only the theme stays in the browser (index.html applies it before the first paint).
      localStorage.setItem(KEY, JSON.stringify({ theme: settings.theme }));
    } catch {
      /* storage unavailable */
    }
    save("settings", settings);
  }, [settings]);

  const resolvedTheme: "light" | "dark" = settings.theme === "system" ? (systemDark ? "dark" : "light") : settings.theme;

  useEffect(() => {
    const r = document.documentElement;
    r.classList.toggle("dark", resolvedTheme === "dark");
    r.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const updateProvider = useCallback(
    (id: string, patch: Partial<Provider>) =>
      setSettings((s) => ({ ...s, providers: s.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
    [],
  );
  const setTheme = useCallback((t: ThemePref) => {
    const r = document.documentElement;
    r.classList.add("theme-transition");
    window.setTimeout(() => r.classList.remove("theme-transition"), 280);
    setSettings((s) => ({ ...s, theme: t }));
  }, []);
  const reset = useCallback(() => setSettings({ ...DEFAULT_SETTINGS, providers: DEFAULT_PROVIDERS }), []);

  const value = useMemo(
    () => ({ settings, update, updateProvider, setTheme, resolvedTheme, reset }),
    [settings, update, updateProvider, setTheme, resolvedTheme, reset],
  );
  return <SettingsCtx.Provider value={value}>{children}</SettingsCtx.Provider>;
}

export interface ModelOption {
  value: string; // providerId::modelId
  provider: Provider;
  id: string;
  label: string;
}

export function listModels(providers: Provider[]): ModelOption[] {
  const out: ModelOption[] = [];
  for (const p of providers) {
    if (!p.enabled) continue;
    for (const raw of p.models.split(",")) {
      const id = raw.trim();
      if (!id) continue;
      const label = p.kind === "demo" ? `Demo · ${id[0].toUpperCase()}${id.slice(1)}` : id;
      out.push({ value: `${p.id}::${id}`, provider: p, id, label });
    }
  }
  return out;
}
