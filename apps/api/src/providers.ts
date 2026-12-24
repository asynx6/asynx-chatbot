import { setTimeout as sleep } from "node:timers/promises";
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface ToolCall { id: string; name: string; arguments: string }
export interface TurnImage { mime: string; data: string }
export type ChatTurn =
  | { role: "user"; content: string; images?: TurnImage[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ProviderSettings {
  temperature?: number;
  maxOutputTokens?: number;
  stream: boolean;
  timeoutSeconds: number;
  retries: number;
}
/** An OpenAI-compatible endpoint. */
export interface ProviderConnection {
  baseUrl: string;
  apiKey: string;
  headers: Record<string, string>;
  settings: ProviderSettings;
}
export interface Completion {
  toolCalls: ToolCall[];
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  reasoningTokens: number | null;
}
export interface StreamRequest {
  model: string;
  system: string;
  turns: ChatTurn[];
  tools: ToolSpec[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

// Forgive a pasted trailing slash, comma or space.
const join = (base: string, path: string) => `${base.replace(/[\s,/]+$/, "")}${path}`;

function headers({ apiKey, headers: extra }: ProviderConnection): Record<string, string> {
  return { ...extra, "content-type": "application/json", ...(apiKey && { authorization: `Bearer ${apiKey}` }) };
}

/** Upstream error bodies are never forwarded to the client because they may echo request data. */
function httpError(status: number): AppError {
  if (status === 401 || status === 403) return new AppError(502, "provider_auth");
  if (status === 404) return new AppError(502, "provider_model_not_found");
  if (status === 429) return new AppError(502, "provider_rate_limited");
  if (status === 400 || status === 413) return new AppError(502, "provider_rejected");
  return new AppError(502, "provider_error");
}

export async function listModels(fetcher: SafeFetch, connection: ProviderConnection): Promise<string[]> {
  const response = await fetcher(join(connection.baseUrl, "/models"), {
    headers: headers(connection),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw httpError(response.status);
  const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
  if (!Array.isArray(body?.data)) throw new AppError(502, "provider_bad_response");
  return body.data.map((m) => m.id).filter((id): id is string => typeof id === "string").sort();
}

async function* sseData(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) if (line.startsWith("data:")) yield line.slice(5).trim();
    if (buffer.length > 1_000_000) throw new AppError(502, "provider_bad_response");
  }
}

const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);

/** Retries only until a response is accepted, so no output is ever produced twice. */
async function post(fetcher: SafeFetch, connection: ProviderConnection, path: string, payload: unknown, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    let delay = 500 * 2 ** attempt;
    let allowed = connection.settings.retries;
    try {
      const response = await fetcher(join(connection.baseUrl, path), {
        method: "POST",
        headers: headers(connection),
        body: JSON.stringify(payload),
        signal,
      });
      if (response.ok && response.body) return response;
      const status = response.status;
      await response.body?.cancel();
      // A rate limit is worth waiting out several times even when the caller asked for fewer retries.
      if (status === 429) allowed = Math.max(connection.settings.retries, 4);
      if (attempt >= allowed || !RETRYABLE.has(status)) throw httpError(status);
      const header = response.headers.get("retry-after");
      const seconds = Number(header) || (header ? (Date.parse(header) - Date.now()) / 1000 : NaN);
      if (Number.isFinite(seconds) && seconds > 0) delay = Math.min(seconds, 30) * 1000;
    } catch (error) {
      if (!(attempt < allowed && error instanceof AppError && error.code === "provider_unreachable")) throw error;
    }
    await sleep(delay, undefined, { signal });
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any -- provider wire formats are untyped JSON */
function parse(data: string): any {
  try {
    return JSON.parse(data);
  } catch {
    throw new AppError(502, "provider_bad_response");
  }
}

/** Server-sent events when streaming, otherwise the whole reply as a single event. */
async function* replies(response: Awaited<ReturnType<typeof post>>, stream: boolean): AsyncGenerator<any> {
  if (!stream) {
    yield parse(await response.text());
    return;
  }
  for await (const data of sseData(response.body as unknown as AsyncIterable<Uint8Array>)) {
    if (data === "[DONE]") {
      yield { done: true };
      return;
    }
    yield parse(data);
  }
}

const emptyCompletion = (): Completion =>
  ({ toolCalls: [], inputTokens: null, outputTokens: null, cachedTokens: null, reasoningTokens: null });

async function streamOpenAI(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
  const { settings } = connection;
  const messages = [
    ...(request.system ? [{ role: "system", content: request.system }] : []),
    ...request.turns.map((turn) => {
      if (turn.role === "tool") return { role: "tool", tool_call_id: turn.toolCallId, content: turn.content };
      if (turn.role === "assistant" && turn.toolCalls?.length) {
        return {
          role: "assistant",
          content: turn.content || null,
          tool_calls: turn.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
        };
      }
      if (turn.role === "user" && turn.images) {
        return {
          role: "user",
          content: [{ type: "text", text: turn.content },
            ...turn.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } }))],
        };
      }
      return { role: turn.role, content: turn.content };
    }),
  ];
  // OpenAI itself renamed the limit; compatible servers generally still expect max_tokens.
  const limit = new URL(connection.baseUrl).hostname === "api.openai.com" ? "max_completion_tokens" : "max_tokens";
  const response = await post(fetcher, connection, "/chat/completions", {
    model: request.model,
    messages,
    stream: settings.stream,
    ...(settings.stream && { stream_options: { include_usage: true } }),
    temperature: settings.temperature,
    [limit]: settings.maxOutputTokens,
    ...(request.tools.length && { tools: request.tools.map((t) => ({ type: "function", function: t })) }),
  }, request.signal);

  const calls: ToolCall[] = [];
  const result = emptyCompletion();
  let finished = false;
  for await (const event of replies(response, settings.stream)) {
    if (event.done) { finished = true; break; }
    if (event.error) throw new AppError(502, "provider_error");
    if (event.usage) {
      result.inputTokens = event.usage.prompt_tokens ?? null;
      result.outputTokens = event.usage.completion_tokens ?? null;
      result.cachedTokens = event.usage.prompt_tokens_details?.cached_tokens ?? null;
      result.reasoningTokens = event.usage.completion_tokens_details?.reasoning_tokens ?? null;
    }
    const choice = event.choices?.[0];
    if (choice?.finish_reason) finished = true;
    const delta = choice?.delta ?? choice?.message;
    if (delta?.content) request.onDelta(delta.content);
    for (const [position, part] of (delta?.tool_calls ?? []).entries()) {
      const call = (calls[part.index ?? position] ??= { id: "", name: "", arguments: "" });
      call.id ||= part.id ?? "";
      call.name ||= part.function?.name ?? "";
      call.arguments += part.function?.arguments ?? "";
    }
  }
  if (!finished) throw new AppError(502, "stream_interrupted");
  result.toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}` }));
  return result;
}

export function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function streamCompletion(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
  const timeout = AbortSignal.timeout(connection.settings.timeoutSeconds * 1000);
  try {
    return await streamOpenAI(fetcher, connection, { ...request, signal: AbortSignal.any([request.signal, timeout]) });
  } catch (error) {
    if (request.signal.aborted) throw error;
    if (timeout.aborted) throw new AppError(504, "provider_timeout");
    if (error instanceof AppError) throw error;
    throw new AppError(502, "stream_interrupted");
  }
}
