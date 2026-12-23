/** Saved agents as the server needs them, so that they can be run and can ask each other. */
import { capabilities } from "./engine";
import { listModels } from "./settings";
import type { Agent, Settings } from "./types";

export function agentSystem(agent: Agent, settings: Settings): string {
  return [settings.systemPrompt, `You are the agent "${agent.name}". ${agent.instructions}`, "Work autonomously with your tools, then finish with a concise report in Markdown."].join("\n\n");
}

/** An agent made before any model was connected uses the current default. */
export function agentModel(agent: Agent, settings: Settings) {
  const models = listModels(settings.providers);
  return agent.model ? models.find((m) => m.value === agent.model) : (models.find((m) => m.value === settings.model) ?? models[0]);
}

export function buildTeam(agents: Agent[], settings: Settings) {
  return agents.slice(0, 20).flatMap((a) => {
    const model = agentModel(a, settings);
    if (!model?.provider.baseUrl) return [];
    return [{
      id: a.id, name: a.name, description: a.description.slice(0, 500), system: agentSystem(a, settings),
      provider: { name: model.provider.name, baseUrl: model.provider.baseUrl, apiKey: model.provider.apiKey },
      model: model.id,
      capabilities: capabilities(settings, a.tools as ("search" | "files" | "terminal" | "code")[]),
      asks: a.asks !== false,
    }];
  });
}
