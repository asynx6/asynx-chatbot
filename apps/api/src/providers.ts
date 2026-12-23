import type { ProviderKind } from "../../../packages/shared/src/index.js";
import { AppError } from "./errors.js";
import type { SafeFetch } from "./ssrf.js";

export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface ToolCall { id: string; name: string; arguments: string }
export interface TurnImage { mime: string; data: string }
export type ChatTurn =
  | { role: "user"; content: string; images?: TurnImage[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ProviderConnection { kind: ProviderKind; baseUrl: string; apiKey: string }
export interface Completion { toolCalls: ToolCall[]; inputTokens: number | null; outputTokens: number | null }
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
  const base = { "content-type": "application/json" };
  if (connection.kind === "anthropic") {
    return { ...base, "anthropic-version": "2023-06-01", ...(connection.apiKey && { "x-api-key": connection.apiKey }) };
  }
  return { ...base, ...(connection.apiKey && { authorization: `Bearer ${connection.apiKey}` }) };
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

async function post(fetcher: SafeFetch, connection: ProviderConnection, path: string, payload: unknown, signal: AbortSignal) {
  const response = await fetcher(join(connection.baseUrl, path), {
    method: "POST",
    headers: headers(connection),
    body: JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]),
  });
  if (!response.ok || !response.body) throw httpError(response.status);
  return response.body as unknown as AsyncIterable<Uint8Array>;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- provider wire formats are untyped JSON */
function parse(data: string): any {
  try {
    return JSON.parse(data);
  } catch {
    throw new AppError(502, "provider_bad_response");
  }
}

async function streamOpenAI(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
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
  const body = await post(fetcher, connection, "/chat/completions", {
    model: request.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(request.tools.length && { tools: request.tools.map((t) => ({ type: "function", function: t })) }),
  }, request.signal);

  const calls: ToolCall[] = [];
  const result: Completion = { toolCalls: calls, inputTokens: null, outputTokens: null };
  let finished = false;
  for await (const data of sseData(body)) {
    if (data === "[DONE]") { finished = true; break; }
    const event = parse(data);
    if (event.error) throw new AppError(502, "provider_error");
    if (event.usage) {
      result.inputTokens = event.usage.prompt_tokens ?? null;
      result.outputTokens = event.usage.completion_tokens ?? null;
    }
    const choice = event.choices?.[0];
    if (choice?.finish_reason) finished = true;
    if (choice?.delta?.content) request.onDelta(choice.delta.content);
    for (const part of choice?.delta?.tool_calls ?? []) {
      const call = (calls[part.index ?? 0] ??= { id: "", name: "", arguments: "" });
      call.id ||= part.id ?? "";
      call.name ||= part.function?.name ?? "";
      call.arguments += part.function?.arguments ?? "";
    }
  }
  if (!finished) throw new AppError(502, "stream_interrupted");
  result.toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}` }));
  return result;
}

async function streamAnthropic(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest): Promise<Completion> {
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
  const body = await post(fetcher, connection, "/messages", {
    model: request.model,
    max_tokens: 8192,
    stream: true,
    messages,
    ...(request.system && { system: request.system }),
    ...(request.tools.length && {
      tools: request.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    }),
  }, request.signal);

  const blocks = new Map<number, ToolCall>();
  const result: Completion = { toolCalls: [], inputTokens: null, outputTokens: null };
  let finished = false;
  for await (const data of sseData(body)) {
    const event = parse(data);
    if (event.type === "error") throw new AppError(502, "provider_error");
    if (event.type === "message_start") result.inputTokens = event.message?.usage?.input_tokens ?? null;
    if (event.type === "message_delta") result.outputTokens = event.usage?.output_tokens ?? result.outputTokens;
    if (event.type === "content_block_start" && event.content_block?.type === "tool_use") {
      blocks.set(event.index, { id: event.content_block.id, name: event.content_block.name, arguments: "" });
    }
    if (event.type === "content_block_delta") {
      if (event.delta?.type === "text_delta") request.onDelta(event.delta.text);
      const call = blocks.get(event.index);
      if (event.delta?.type === "input_json_delta" && call) call.arguments += event.delta.partial_json;
    }
    if (event.type === "message_stop") { finished = true; break; }
  }
  if (!finished) throw new AppError(502, "stream_interrupted");
  result.toolCalls = [...blocks.values()];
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

export function streamCompletion(fetcher: SafeFetch, connection: ProviderConnection, request: StreamRequest) {
  return connection.kind === "anthropic"
    ? streamAnthropic(fetcher, connection, request)
    : streamOpenAI(fetcher, connection, request);
}
