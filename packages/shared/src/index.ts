/** Types and validation schemas shared by the API, the runner and the web client. */
import { z } from "zod";

import { LANGUAGES, SKILL_PERMISSIONS } from "./constants.js";

export { LANGUAGES, SKILL_PERMISSIONS, type Language, type SkillPermission } from "./constants.js";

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
  archived: z.boolean().optional(),
  instructions: z.string().max(8_000).optional(),
  projectId: z.uuid().nullable().optional(),
  /** Work in the project's shared files instead of this conversation's own workspace. */
  sharedFiles: z.boolean().optional(),
});
export const conversationCreateSchema = z.object({ projectId: z.uuid().optional(), sharedFiles: z.boolean().default(false) });
export const messagePatchSchema = z.object({ pinned: z.boolean().optional(), feedback: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional() });
export const projectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(""),
  instructions: z.string().max(8_000).default(""),
  archived: z.boolean().default(false),
});
export interface Project { id: string; name: string; description: string; instructions: string; archived: boolean; updatedAt: string }

export const runSchema = z.object({
  /** Omit to regenerate the last assistant answer. */
  content: z.string().trim().min(1).max(100_000).optional(),
  /** Replace this user message (and everything after it) before running. */
  editMessageId: z.uuid().optional(),
  /** Workspace paths to send with the message. */
  attachments: z.array(z.string().min(1).max(500)).max(8).default([]),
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
export interface Conversation {
  id: string; title: string; pinned: boolean; archived: boolean; instructions: string;
  projectId: string | null; sharedFiles: boolean; parentId: string | null; updatedAt: string;
}
export interface Source { n: number; title: string; url: string }
export interface ToolStep {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  /** Web sources this step retrieved, numbered across the whole answer. */
  sources?: Source[];
  status: "pending_approval" | "running" | "done" | "error" | "denied" | "cancelled";
  output: string;
}
export type MessageStatus = "complete" | "streaming" | "interrupted" | "error";
export interface Message {
  id: string;
  role: "user" | "assistant";
  pinned: boolean;
  feedback: number;
  attachments: string[];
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
  | { type: "ready"; terminalId: string }
  | { type: "output"; chunk: string }
  | { type: "exit"; exitCode: number | null; timedOut: boolean; truncated: boolean }
  | { type: "error"; code: string };

/** The portable skill manifest used for import, export and editing. */
export const skillSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  description: z.string().trim().min(1).max(300),
  version: z.string().trim().min(1).max(30).default("1.0.0"),
  author: z.string().max(100).default(""),
  license: z.string().max(100).default(""),
  instructions: z.string().min(1).max(20_000),
  permissions: z.array(z.enum(SKILL_PERMISSIONS)).default([]),
  files: z.record(
    z.string().max(100).regex(/^[\w.-]+(\/[\w.-]+)*$/).refine((p) => !p.split("/").some((s) => s === "." || s === "..")),
    z.string().max(50_000),
  ).default({}).refine((f) => Object.keys(f).length <= 20 && Object.values(f).join("").length <= 200_000),
});
export type SkillManifest = z.output<typeof skillSchema>;
export interface Skill extends SkillManifest { id: string; enabled: boolean; checksum: string; updatedAt: string }
