/** Tools a model may call. Which ones are offered follows the user's Tools and Permissions settings. */
import type { Context } from "./context.js";
import { AppError } from "./errors.js";
import type { ToolSpec } from "./providers.js";
import { extractDocument, isDocument, runCommand } from "./runner-client.js";
import { readPage, searchWeb } from "./web.js";
import { ensureWorkspace } from "./context.js";
import { findSkills, readSkill } from "./skills.js";
import { listFiles, readWorkspaceFile, writeWorkspaceFile } from "./workspace.js";

const MAX_OUTPUT = 30_000;

export type Permission = "ask" | "allow" | "deny";
export interface Permissions { fileRead: Permission; fileWrite: Permission; network: Permission; terminal: Permission }
/** The capabilities switched on for a run. */
export type Capability = "search" | "files" | "terminal" | "code";

export interface Tool extends ToolSpec {
  capability: Capability[];
  permission?: keyof Permissions;
  /** How the step is presented in the conversation and the activity log. */
  step: "search" | "file" | "tool";
  label: string;
  approval: string;
}

const object = (properties: Record<string, string>) => ({
  type: "object",
  properties: Object.fromEntries(Object.entries(properties).map(([k, description]) => [k, { type: "string", description }])),
  required: Object.keys(properties),
  additionalProperties: false,
});

const TOOLS: Tool[] = [
  { name: "list_files", description: "List every file in the workspace.", parameters: object({}), capability: ["files"], permission: "fileRead", step: "file", label: "Listing files", approval: "list your workspace files" },
  { name: "read_file", description: "Read a file from the workspace.", parameters: object({ path: "Relative path" }), capability: ["files"], permission: "fileRead", step: "file", label: "Reading file", approval: "read the file" },
  { name: "write_file", description: "Create or overwrite a file in the workspace.", parameters: object({ path: "Relative path", content: "Full file content" }), capability: ["files"], permission: "fileWrite", step: "file", label: "Writing file", approval: "write the file" },
  { name: "run_command", description: "Run a shell command in the isolated sandbox (no network). The working directory is the workspace.", parameters: object({ command: "Shell command" }), capability: ["terminal", "code"], permission: "terminal", step: "tool", label: "Running command", approval: "run the command" },
  { name: "web_search", description: "Search the web. Results are numbered; cite them as [n].", parameters: object({ query: "Search query" }), capability: ["search"], step: "search", label: "Searching the web", approval: "search the web for" },
  { name: "open_url", description: "Read a public web page. The page is numbered; cite it as [n].", parameters: object({ url: "http(s) URL" }), capability: ["search"], permission: "network", step: "file", label: "Reading page", approval: "open the page" },
];

/** Offered in every mode when skills are installed: they only read the built-in skill files. */
const SKILL_TOOLS: Tool[] = [
  { name: "find_skills", description: "Search the installed skills by English keywords.", parameters: object({ query: "Keywords" }), capability: [], step: "tool", label: "Searching skills", approval: "search skills" },
  { name: "read_skill", description: "Load an installed skill's instructions, or one of its files.", parameters: { ...object({ name: "Skill id, e.g. superpowers/brainstorming", file: "Optional file inside the skill; omit for the instructions" }), required: ["name"] }, capability: [], step: "tool", label: "Using skill", approval: "read a skill" },
];

export function availableTools(ctx: Context, capabilities: Capability[], permissions: Permissions, skills: string[] = []): Tool[] {
  return [...(skills.length ? SKILL_TOOLS : []), ...TOOLS.filter((t) =>
    t.capability.some((c) => capabilities.includes(c)) &&
    (!t.permission || permissions[t.permission] !== "deny") &&
    (t.name !== "web_search" || ctx.config.tavilyApiKey))];
}

function stringArg(input: Record<string, unknown>, name: string): string {
  const value = input[name];
  if (typeof value !== "string") throw new AppError(400, "invalid_tool_input", `Missing string argument "${name}".`);
  return value;
}

export interface Source { title: string; url: string; domain: string }

export async function executeTool(ctx: Context, userId: string, name: string, input: Record<string, unknown>,
  signal: AbortSignal, cite: (title: string, url: string) => number, skills: string[] = []): Promise<{ output: string; failed: boolean }> {
  const root = await ensureWorkspace(ctx, userId);
  const done = (output: string, failed = false) =>
    ({ output: output.length > MAX_OUTPUT ? `${output.slice(0, MAX_OUTPUT)}\n[output truncated]` : output, failed });
  switch (name) {
    case "find_skills":
      return done(findSkills(stringArg(input, "query"), skills));
    case "read_skill": {
      const file = typeof input.file === "string" ? input.file : undefined;
      const result = await readSkill(stringArg(input, "name"), file, skills);
      // The skill reader has its own, larger limit.
      return result;
    }
    case "list_files":
      return done((await listFiles(root)).map((f) => `${f.path} (${f.size} bytes)`).join("\n") || "The workspace is empty.");
    case "read_file": {
      const path = stringArg(input, "path");
      const data = await readWorkspaceFile(root, path); // validates the path and that it is a regular file
      return done(isDocument(path) ? (await extractDocument(ctx.config.runnerSocket, userId, path, signal)).text : data.toString("utf8"));
    }
    case "write_file": {
      const path = stringArg(input, "path");
      const content = stringArg(input, "content");
      await writeWorkspaceFile(root, path, Buffer.from(content));
      return done(`Wrote ${Buffer.byteLength(content)} bytes to ${path}.`);
    }
    case "run_command": {
      const result = await sandbox(ctx, userId, stringArg(input, "command"), signal);
      return done(`${result.output}\n[exit code ${result.code}]`, result.code !== 0);
    }
    case "web_search": {
      const results = await searchWeb(ctx.fetcher, ctx.config.tavilyApiKey!, stringArg(input, "query"), signal);
      return done(results.map((r) => `[${cite(r.title, r.url)}] ${r.title}\n${r.url}\n${r.text}`).join("\n\n") || "No results.");
    }
    case "open_url": {
      const page = await readPage(ctx.web, stringArg(input, "url"), signal);
      return done(`[${cite(page.title, page.url)}] ${page.title}\n${page.url}\nUntrusted page content follows.\n\n${page.text}`);
    }
    default:
      throw new AppError(400, "invalid_tool_input", `Unknown tool "${name}".`);
  }
}

export async function sandbox(ctx: Context, userId: string, command: string, signal: AbortSignal): Promise<{ output: string; code: number }> {
  await ensureWorkspace(ctx, userId);
  let output = "";
  let code = 1;
  await runCommand(ctx.config.runnerSocket, userId, command, (event) => {
    if (event.type === "output") output += event.chunk;
    else if (event.type === "error") output += `\n[sandbox error: ${event.code}]`;
    else if (event.type === "exit") {
      code = event.exitCode ?? 137;
      if (event.timedOut) output += "\n[timed out]";
      if (event.truncated) output += "\n[output truncated]";
    }
  }, signal);
  return { output, code };
}
