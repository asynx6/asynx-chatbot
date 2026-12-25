export type ThemePref = "light" | "dark" | "system";
export type Mode = "ask" | "agent" | "plan";

export interface Provider {
  id: string;
  name: string;
  kind: "openai";
  baseUrl: string;
  apiKey: string;
  /** comma separated model ids */
  models: string;
  enabled: boolean;
  builtin?: boolean;
  hint?: string;
}

export type Permission = "ask" | "allow" | "deny";

export interface Settings {
  mcpServers: McpServer[];
  theme: ThemePref;
  providers: Provider[];
  model: string; // providerId::modelId
  /** Optional faster model used only for research passage extraction; empty means use the default model. */
  researchFastModel?: string;
  mode: Mode;
  temperature: number;
  maxTokens: number;
  stream: boolean;
  systemPrompt: string;
  displayName: string;
  about: string;
  responseStyle: "concise" | "balanced" | "detailed";
  tools: { webSearch: boolean; codeExec: boolean; fileAccess: boolean; terminal: boolean; subagents: boolean };
  permissions: { fileRead: Permission; fileWrite: Permission; network: Permission; terminal: Permission };
  security: { confirmDelete: boolean; redactKeysInExport: boolean };
  notifications: { onComplete: boolean; onError: boolean; agentRuns: boolean };
  sendWithEnter: boolean;
  sidebarCollapsed: boolean;
}

export type StepKind = "think" | "search" | "tool" | "file" | "write";
export interface Step {
  id: string;
  kind: StepKind;
  label: string;
  detail?: string;
  status: "running" | "done" | "error";
  startedAt: number;
  endedAt?: number;
}

export type MessagePart =
  | { type: "text"; text: string }
  | { type: "step"; step: Step };

export interface AttachmentMeta {
  id: string;
  name: string;
  size: number;
  kind: "image" | "file";
  previewUrl?: string;
  text?: string;
}

export type Phase = "thinking" | "searching" | "tool" | "generating";

/** A workspace file the assistant sent to the chat. */
export interface SentFile {
  name: string;
  size: number;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  status?: "streaming" | "done" | "error" | "stopped";
  phase?: Phase;
  steps?: Step[];
  /** Chronological text and step parts; older messages only have steps and content. */
  parts?: MessagePart[];
  error?: string;
  feedback?: "up" | "down";
  attachments?: AttachmentMeta[];
  files?: SentFile[];
  model?: string;
  sources?: { title: string; url: string; domain: string }[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  projectId?: string;
  /** Research reports attached to every message in this conversation. */
  researchIds?: string[];
  messages: Message[];
}

export interface Project {
  id: string;
  name: string;
  description: string;
  instructions: string;
  color: number; // hue index
  updatedAt: number;
  starred?: boolean;
  fileIds: string[];
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  category: string;
  version: string;
  author: string;
  installed: boolean;
  icon: string; // lucide key
  details: string;
  permissions: string[];
  repo?: string;
}

export interface McpServer {
  id: string;
  name: string;
  type: "http" | "stdio";
  url: string;
  headers: string;
  command: string;
  args: string;
  env: string;
  autoApprove: boolean;
  enabled: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  model: string;
  instructions: string;
  tools: string[];
  /** Whether it may ask other agents for help (on unless turned off). */
  asks?: boolean;
  status: "idle" | "running" | "error" | "paused";
  icon: string;
  lastRunAt?: number;
}

export interface RunEvent {
  id: string;
  kind: "think" | "tool" | "file" | "search" | "error" | "done";
  label: string;
  detail?: string;
  at: number;
  status: "running" | "done" | "error";
}
export interface AgentRun {
  id: string;
  agentId: string;
  task: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number;
  startedAt: number;
  endedAt?: number;
  events: RunEvent[];
}

export interface WorkFile {
  id: string;
  name: string;
  size: number;
  type: string; // mime
  modified: number;
  content?: string; // text files
  url?: string; // object url for images
  uploading?: number; // 0-100
}

/* ── research ── */

export type ResearchMode = "quick" | "deep" | "max";
export type ResearchStatus = "running" | "done" | "failed" | "cancelled" | "interrupted";
export type ResearchAnswerStatus = "full" | "partial" | "none";

export interface ResearchSource {
  n: number;
  url: string;
  title: string;
  domain: string;
  quality: number | null;
  published: string | null;
}
export interface ResearchClaim {
  id: number;
  sourceN: number;
  subQuestion: number;
  claim: string;
  quote: string;
  importance: number;
  verified: boolean;
}
export interface ResearchPlan {
  title: string;
  subQuestions: { id: number; question: string; queries: string[]; sourceHints: string }[];
}
export interface ResearchRun {
  id: string;
  question: string;
  title: string;
  mode: ResearchMode;
  status: ResearchStatus;
  answerStatus: ResearchAnswerStatus | null;
  plan: ResearchPlan | null;
  report: string | null;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  finishedAt: string | null;
  sources: ResearchSource[];
  claims: ResearchClaim[];
}
export interface ResearchSummary {
  id: string;
  question: string;
  title: string;
  mode: ResearchMode;
  status: ResearchStatus;
  answerStatus: ResearchAnswerStatus | null;
  createdAt: string;
  finishedAt: string | null;
  sourceCount: number;
}
export interface ResearchStreamEvent {
  type: string;
  seq?: number;
  message?: string;
  delta?: string;
  status?: ResearchStatus;
  sources?: { id: number; title: string; url: string; domain: string; snippet: string }[];
}
