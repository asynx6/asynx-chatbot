/**
 * Saved agents working as a team. Each has an ID, a folder of its own (agents/<id>/) and may
 * ask the others for help; shared/ is the common folder. The folders keep their work apart,
 * they are not a security boundary: a terminal command can reach the whole workspace.
 */
import { z } from "zod";
import { AppError } from "./errors.js";
import type { ToolSpec } from "./providers.js";
import { listFiles } from "./workspace.js";

export const MAX_CHAIN = 3;
export const MAX_DELEGATIONS = 8;

export const agentId = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const homeOf = (id: string) => `agents/${id}`;

export interface AgentProfile { id: string; name: string; description: string }

/**
 * Where a path written by an agent really is. Plain paths are in its own folder; "shared/" and
 * "agents/<id>/" name those folders; "workspace/" names the user's own files. Reading or editing
 * a plain path that the agent does not have falls back to the user's file of that name.
 */
export async function agentPath(root: string, self: string, file: string, access: "read" | "edit" | "write"): Promise<string> {
  if (file.startsWith("shared/")) return file;
  if (file.startsWith("workspace/")) return file.slice("workspace/".length);
  const other = /^agents\/([^/]+)(?:\/|$)/.exec(file)?.[1];
  if (other) {
    if (other !== self && access !== "read") {
      throw new AppError(403, "invalid_tool_input", `agents/${other}/ belongs to another agent. Write to shared/ or to your own folder.`);
    }
    return file;
  }
  const own = `${homeOf(self)}/${file}`;
  if (access === "write") return own;
  const paths = new Set((await listFiles(root)).map((f) => f.path));
  return !paths.has(own) && paths.has(file) ? file : own;
}

export function agentBriefing(self: AgentProfile, others: AgentProfile[]): string {
  return [
    `Your agent ID is ${self.id} and your name is ${self.name}.`,
    `Your folder is ${homeOf(self.id)}/: plain file paths are inside it and commands start there. Put files meant for other agents in shared/ (from a command: ../../shared/). The user's own files are under workspace/. You may read other agents' folders (agents/<id>/) but not change them.`,
    others.length ? `Other agents you can ask for help with ask_agent:\n${others.map((a) => `- ${a.id}: ${a.name}${a.description ? ` — ${a.description}` : ""}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

export const teamTools = (others: AgentProfile[]): ToolSpec[] => others.length ? [{
  name: "ask_agent",
  description: `Ask another agent to do a task or answer a question, and wait for its reply. It sees only your message, so include what it needs and name the files (put them in shared/ first). Agents: ${others.map((a) => `${a.id} (${a.name})`).join(", ")}.`,
  parameters: {
    type: "object",
    properties: { agent_id: { type: "string", description: "ID of the agent to ask" }, message: { type: "string", description: "The task or question, with its context" } },
    required: ["agent_id", "message"],
    additionalProperties: false,
  },
}] : [];
