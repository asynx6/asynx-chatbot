import { listModels, type ModelOption } from "@/lib/settings";
import type { Provider, ResearchMode, ResearchStatus } from "@/lib/types";

export const MODE_LABEL: Record<ResearchMode, string> = { quick: "Quick", deep: "Deep", max: "Max" };

export const STATUS: Record<ResearchStatus, { label: string; tone: "neutral" | "accent" | "success" | "warning" | "danger" }> = {
  running: { label: "Running", tone: "accent" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  interrupted: { label: "Interrupted", tone: "warning" },
};

/** The provider and model chosen in Settings, in the shape POST /api/research expects. */
export function modelPayload(settings: { providers: Provider[]; model: string; researchFastModel?: string }) {
  const models: ModelOption[] = listModels(settings.providers);
  const model = models.find((m) => m.value === settings.model) ?? models[0];
  if (!model) return {};
  const fast = settings.researchFastModel ? models.find((m) => m.value === settings.researchFastModel) : undefined;
  return {
    provider: { name: model.provider.name, baseUrl: model.provider.baseUrl, apiKey: model.provider.apiKey }, model: model.id,
    ...(fast && { fastProvider: { name: fast.provider.name, baseUrl: fast.provider.baseUrl, apiKey: fast.provider.apiKey }, fastModel: fast.id }),
  };
}

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
