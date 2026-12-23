import { setTimeout as sleep } from "node:timers/promises";
import type { ProviderKind, ProviderSettings } from "../../../packages/shared/src/index.js";
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
/** `signature` is opaque state some providers require to be echoed with the call. */
export interface ToolCall { id: string; name: string; arguments: string; signature?: string }
export interface TurnImage { mime: string; data: string }
export type ChatTurn =
  | { role: "user"; content: string; images?: TurnImage[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ProviderConnection {
  kind: ProviderKind;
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

const join = (base: string, path: string) => `${base.replace(/\/+$/, "")}${path}`;

function headers(connection: ProviderConnection): Record<string, string> {
  const { apiKey, kind } = connection;
  const base = { ...connection.headers, "content-type": "application/json" };
  if (kind === "anthropic") return { ...base, "anthropic-version": "2023-06-01", ...(apiKey && { "x-api-key": apiKey }) };
  if (kind === "gemini") return { ...base, ...(apiKey && { "x-goog-api-key": apiKey }) };
  return { ...base, ...(apiKey && { authorization: `Bearer ${apiKey}` }) };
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
  const gemini = connection.kind === "gemini";
  const response = await fetcher(join(connection.baseUrl, gemini ? "/models?pageSize=1000" : "/models"), {
    headers: headers(connection),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw httpError(response.status);
  const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }[]; models?: { name?: unknown }[] } | null;
  const list = gemini ? body?.models : body?.data;
  if (!Array.isArray(list)) throw new AppError(502, "provider_bad_response");
  return list.map((m: { id?: unknown; name?: unknown }) => (gemini && typeof m.name === "string" ? m.name.replace(/^models\//, "") : m.id))
    .filter((id): id is string => typeof id === "string").sort();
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
    const more = attempt < connection.settings.retries;
    let delay = 500 * 2 ** attempt;
    try {
      const response = await fetcher(join(connection.baseUrl, path), {
        method: "POST",
        headers: headers(connection),
        body: JSON.stringify(payload),
        signal,
      });
      if (response.ok && response.body) return response;
      await response.body?.cancel();
      if (!more || !RETRYABLE.has(response.status)) throw httpError(response.status);
      const after = Number(response.headers.get("retry-after"));
      if (after > 0) delay = Math.min(after, 10) * 1000;
    } catch (error) {
      if (!(more && error instanceof AppError && error.code === "provider_unreachable")) throw error;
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
    top_p: settings.topP,
    [limit]: settings.maxOutputTokens,
    frequency_penalty: settings.frequencyPenalty,
    presence_penalty: settings.presencePenalty,
    reasoning_effort: settings.reasoningEffort,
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

/** Presents a non-streaming Anthropic reply as the events the stream would have sent. */
function anthropicEvents(body: any): any[] {
  if (body.done || body.type !== "message") return [body];
  return [
    { type: "message_start", message: body },
    ...(body.content ?? []).flatMap((block: any, index: number) => [
      { type: "content_block_start", index, content_block: block },
      { type: "content_block_delta", index, delta: block.type === "text"
        ? { type: "text_delta", text: block.text }
        : { type: "input_json_delta", partial_json: JSON.stringify(block.input ?? {}) } },
    ]),
    { type: "message_delta", usage: body.usage },
    { type: "message_stop" },
  ];
}

async function streamAnthropic(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
  const { settings } = connection;
  const messages: { role: string; content: any }[] = [];
  for (const turn of request.turns) {
    if (turn.role === "tool") {
      const block = { type: "tool_result", tool_use_id: turn.toolCallId, content: turn.content };
      const last = messages.at(-1);
      if (last?.role === "user" && Array.isArray(last.content)) last.content.push(block);
      else messages.push({ role: "user", content: [block] });
    } else if (turn.role === "assistant" && turn.toolCalls?.length) {
      messages.push({
        role: "assistant",
        content: [
          ...(turn.content ? [{ type: "text", text: turn.content }] : []),
          ...turn.toolCalls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: parseArgs(c.arguments) })),
        ],
      });
    } else if (turn.role === "user" && turn.images) {
      messages.push({
        role: "user",
        content: [...turn.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } })),
          { type: "text", text: turn.content }],
      });
    } else {
      messages.push({ role: turn.role, content: turn.content });
    }
  }
  const response = await post(fetcher, connection, "/messages", {
    model: request.model,
    max_tokens: settings.maxOutputTokens ?? 8192,
    stream: settings.stream,
    temperature: settings.temperature,
    top_p: settings.topP,
    messages,
    ...(request.system && { system: request.system }),
    ...(request.tools.length && {
      tools: request.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    }),
  }, request.signal);

  const blocks = new Map<number, ToolCall>();
  const result = emptyCompletion();
  let finished = false;
  for await (const reply of replies(response, settings.stream)) {
    for (const event of settings.stream ? [reply] : anthropicEvents(reply)) {
      if (event.type === "error") throw new AppError(502, "provider_error");
      if (event.type === "message_start") {
        result.inputTokens = event.message?.usage?.input_tokens ?? null;
        result.cachedTokens = event.message?.usage?.cache_read_input_tokens ?? null;
      }
      if (event.type === "message_delta") result.outputTokens = event.usage?.output_tokens ?? result.outputTokens;
      if (event.type === "content_block_start" && event.content_block?.type === "tool_use") {
        blocks.set(event.index, { id: event.content_block.id, name: event.content_block.name, arguments: "" });
      }
      if (event.type === "content_block_delta") {
        if (event.delta?.type === "text_delta") request.onDelta(event.delta.text);
        const call = blocks.get(event.index);
        if (event.delta?.type === "input_json_delta" && call) call.arguments += event.delta.partial_json;
      }
      if (event.type === "message_stop") finished = true;
    }
    if (finished) break;
  }
  if (!finished) throw new AppError(502, "stream_interrupted");
  result.toolCalls = [...blocks.values()];
  return result;
}

/** Gemini accepts an OpenAPI subset that has no `additionalProperties`. */
function geminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(geminiSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "additionalProperties").map(([k, v]) => [k, geminiSchema(v)]));
}

async function streamGemini(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
  const { settings } = connection;
  const names = new Map<string, string>();
  const contents: { role: string; parts: any[] }[] = [];
  for (const turn of request.turns) {
    let role = "user";
    let parts: any[];
    if (turn.role === "tool") {
      parts = [{ functionResponse: { name: names.get(turn.toolCallId) ?? "tool", response: { content: turn.content } } }];
    } else if (turn.role === "assistant") {
      role = "model";
      for (const call of turn.toolCalls ?? []) names.set(call.id, call.name);
      parts = [
        ...(turn.content ? [{ text: turn.content }] : []),
        ...(turn.toolCalls ?? []).map((c) => ({
          functionCall: { name: c.name, args: parseArgs(c.arguments) },
          ...(c.signature && { thoughtSignature: c.signature }),
        })),
      ];
    } else {
      parts = [{ text: turn.content }, ...(turn.images ?? []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } }))];
    }
    const last = contents.at(-1);
    if (last?.role === role) last.parts.push(...parts); // results of parallel calls belong to one turn
    else contents.push({ role, parts });
  }
  const action = settings.stream ? "streamGenerateContent?alt=sse" : "generateContent";
  const response = await post(fetcher, connection, `/models/${encodeURIComponent(request.model)}:${action}`, {
    contents,
    ...(request.system && { systemInstruction: { parts: [{ text: request.system }] } }),
    ...(request.tools.length && {
      tools: [{ functionDeclarations: request.tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }],
    }),
    generationConfig: {
      temperature: settings.temperature,
      topP: settings.topP,
      maxOutputTokens: settings.maxOutputTokens,
      frequencyPenalty: settings.frequencyPenalty,
      presencePenalty: settings.presencePenalty,
    },
  }, request.signal);

  const result = emptyCompletion();
  let finished = false;
  for await (const event of replies(response, settings.stream)) {
    if (event.error) throw new AppError(502, "provider_error");
    if (event.promptFeedback?.blockReason) throw new AppError(502, "provider_rejected");
    const usage = event.usageMetadata;
    if (usage) {
      result.inputTokens = usage.promptTokenCount ?? null;
      result.outputTokens = usage.candidatesTokenCount === undefined && usage.thoughtsTokenCount === undefined
        ? null : (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
      result.cachedTokens = usage.cachedContentTokenCount ?? null;
      result.reasoningTokens = usage.thoughtsTokenCount ?? null;
    }
    const candidate = event.candidates?.[0];
    for (const part of candidate?.content?.parts ?? []) {
      if (part.text && !part.thought) request.onDelta(part.text);
      if (part.functionCall) {
        result.toolCalls.push({
          id: part.functionCall.id ?? `call_${result.toolCalls.length}_${Date.now().toString(36)}`,
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args ?? {}),
          signature: part.thoughtSignature,
        });
      }
    }
    if (candidate?.finishReason) finished = true;
  }
  if (!finished) throw new AppError(502, "stream_interrupted");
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

const ADAPTERS = { openai: streamOpenAI, anthropic: streamAnthropic, gemini: streamGemini };

export async function streamCompletion(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
  const timeout = AbortSignal.timeout(connection.settings.timeoutSeconds * 1000);
  try {
    return await ADAPTERS[connection.kind](fetcher, connection, { ...request, signal: AbortSignal.any([request.signal, timeout]) });
  } catch (error) {
    if (request.signal.aborted) throw error;
    if (timeout.aborted) throw new AppError(504, "provider_timeout");
    if (error instanceof AppError) throw error;
    throw new AppError(502, "stream_interrupted");
  }
}
