/** Types and validation schemas shared by the API, the runner and the web client. */
import { z } from "zod";

import { LANGUAGES } from "./constants.js";

export { LANGUAGES, type Language } from "./constants.js";

export const AGENT_MODES = ["chat", "agent"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

/** ask: approve every write and command. auto: trusted workspace. readonly: no writes, no commands. */
export const APPROVAL_POLICIES = ["ask", "auto", "readonly"] as const;
export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export const PROVIDER_KINDS = ["openai", "anthropic"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export const credentialsSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(10).max(200),
});

export const providerSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(PROVIDER_KINDS),
  baseUrl: z.url({ protocol: /^https?$/ }).max(300),
  apiKey: z.string().max(500).optional(),
  defaultModel: z.string().trim().max(200).default(""),
});
export type ProviderInput = z.input<typeof providerSchema>;

export const conversationPatchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  pinned: z.boolean().optional(),
});

export const runSchema = z.object({
  /** Omit to regenerate the last assistant answer. */
  content: z.string().trim().min(1).max(100_000).optional(),
  /** Replace this user message (and everything after it) before running. */
  editMessageId: z.uuid().optional(),
  providerId: z.uuid(),
  model: z.string().trim().min(1).max(200),
  mode: z.enum(AGENT_MODES).default("chat"),
  policy: z.enum(APPROVAL_POLICIES).default("ask"),
});
export type RunInput = z.input<typeof runSchema>;

export const settingsSchema = z.object({
  language: z.enum(LANGUAGES).optional(),
  theme: z.enum(["dark", "light"]).optional(),
  instructions: z.string().max(8_000).optional(),
});
export type Settings = Required<z.infer<typeof settingsSchema>>;

export interface User { id: string; email: string }
export interface Provider { id: string; name: string; kind: ProviderKind; baseUrl: string; defaultModel: string; keyHint: string }
export interface Conversation { id: string; title: string; pinned: boolean; updatedAt: string }
export interface ToolStep {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  status: "pending_approval" | "running" | "done" | "error" | "denied" | "cancelled";
  output: string;
}
export type MessageStatus = "complete" | "streaming" | "interrupted" | "error";
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  model: string | null;
  steps: ToolStep[];
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  createdAt: string;
}
export interface FileEntry { path: string; size: number; modifiedAt: string }
export interface Checkpoint { id: string; label: string; createdAt: string }
export interface FileChange { path: string; change: "added" | "removed" | "modified"; diff: string }

export type StreamEvent =
  | { type: "message.started"; userMessage: Message | null; message: Message }
  | { type: "message.delta"; delta: string }
  | { type: "tool.updated"; step: ToolStep }
  | { type: "tool.output"; stepId: string; chunk: string }
  | { type: "message.completed"; message: Message };

export type CommandEvent =
  | { type: "output"; chunk: string }
  | { type: "exit"; exitCode: number | null; timedOut: boolean; truncated: boolean }
  | { type: "error"; code: string };
