/** Model calls for research: JSON checked with zod, tokens counted against the run's budget. */
import type { z } from "zod";
import type { Context } from "../context.js";
import { streamCompletion } from "../providers.js";
import type { Mode, ResearchEvent } from "./store.js";

export interface Budget {
  subQuestions: number;
  rounds: number;
  perRound: number;
  maxSources: number;
  maxTokens: number;
}

export const BUDGET: Record<Mode, Budget> = {
  quick: { subQuestions: 3, rounds: 2, perRound: 5, maxSources: 15, maxTokens: 500_000 },
  deep: { subQuestions: 8, rounds: 4, perRound: 8, maxSources: 120, maxTokens: 6_000_000 },
  max: { subQuestions: 12, rounds: 6, perRound: 10, maxSources: 300, maxTokens: 20_000_000 },
};

export interface Model {
  provider: { baseUrl: string; apiKey: string };
  model: string;
  /** Optional second model for extraction; everything else uses the strong model. */
  fast?: { provider: { baseUrl: string; apiKey: string }; model: string };
}

/** Everything a research step needs: the run, the model, the budget and where to report progress. */
export interface RunContext {
  ctx: Context;
  ref: { id: string; userId: string };
  mode: Mode;
  question: string;
  model: Model | undefined;
  signal: AbortSignal;
  budget: Budget;
  used: { input: number; output: number };
  emit: (event: ResearchEvent) => void;
  /** False once the token budget is spent: stop looking and write what there is. */
  canSpend(): boolean;
  ask(system: string, content: string, options?: { fast?: boolean }): Promise<string>;
}

export function createRunContext(
  ctx: Context, run: { id: string; userId: string; question: string; mode: Mode }, model: Model | undefined,
  signal: AbortSignal, emit: (event: ResearchEvent) => void, budget?: Budget,
): RunContext {
  const state: RunContext = {
    ctx,
    ref: { id: run.id, userId: run.userId },
    mode: run.mode,
    question: run.question,
    model,
    signal,
    budget: budget ?? BUDGET[run.mode],
    used: { input: 0, output: 0 },
    emit,
    canSpend: () => state.used.input + state.used.output < state.budget.maxTokens,
    ask: async (system, content, options) => {
      if (!model) throw new Error("No model is connected.");
      const chosen = options?.fast && model.fast ? model.fast : model;
      let text = "";
      const completion = await streamCompletion(ctx.fetcher, {
        ...chosen.provider, headers: {},
        // 429s and transient failures are retried with backoff in providers.ts; keep going for a while.
        settings: { temperature: 0.3, stream: true, retries: 4, timeoutSeconds: 300 },
      }, {
        model: chosen.model, system, tools: [], signal, turns: [{ role: "user", content }],
        onDelta: (delta) => { text += delta; },
      });
      // Providers that do not report usage still need to count against the budget.
      state.used.input += completion.inputTokens ?? Math.ceil((system.length + content.length) / 4);
      state.used.output += completion.outputTokens ?? Math.ceil(text.length / 4);
      return text;
    },
  };
  return state;
}

const FENCE = /^```(?:json)?\s*([\s\S]*?)```\s*$/i;

/** Today's date, which every research prompt carries. */
export const today = () => new Date().toISOString().slice(0, 10);

function parseJson<T>(reply: string, schema: z.ZodType<T>): T {
  const raw = reply.trim().replace(FENCE, "$1").trim();
  const start = raw.search(/[[{]/);
  const end = Math.max(raw.lastIndexOf("}"), raw.lastIndexOf("]"));
  const body = start < 0 || end < start ? raw : raw.slice(start, end + 1);
  return schema.parse(JSON.parse(body) as unknown);
}

/** Asks for JSON, checks it with `schema`, and retries once with the error before giving up. */
export async function askJson<T>(run: RunContext, system: string, content: string, schema: z.ZodType<T>, options?: { fast?: boolean }): Promise<T> {
  let problem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt ? `${content}\n\nYour previous reply could not be used: ${problem}. Reply again with JSON that matches the required format and nothing else.` : content;
    const reply = await run.ask(system, prompt, options);
    try {
      return parseJson(reply, schema);
    } catch (error) {
      problem = (error instanceof Error ? error.message : "invalid JSON").replace(/\s+/g, " ").slice(0, 200);
    }
  }
  throw new Error(`The model did not return valid JSON twice: ${problem}`);
}
