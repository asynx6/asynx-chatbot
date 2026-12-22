import type { ApprovalPolicy } from "../../../packages/shared/src/index.js";
import { AppError } from "./errors.js";
import { ensureWorkspace, type Context } from "./context.js";
import type { ToolSpec } from "./providers.js";
import { runCommand } from "./runner-client.js";
import { listFiles, readWorkspaceFile, writeWorkspaceFile } from "./workspace.js";

const MAX_TOOL_OUTPUT = 30_000;

interface Tool extends ToolSpec {
  /** Changes the workspace: blocked in read-only mode and preceded by a checkpoint. */
  mutates: boolean;
  /** Needs approval under the "ask" policy. */
  risky: boolean;
}

const text = (description: string) => ({ type: "string", description });
const object = (properties: Record<string, unknown>) =>
  ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

const TOOLS: Tool[] = [
  { name: "list_files", description: "List every file in the workspace.", parameters: object({}), mutates: false, risky: false },
  { name: "read_file", description: "Read a text file from the workspace.", parameters: object({ path: text("Relative path") }), mutates: false, risky: false },
  { name: "write_file", description: "Create or overwrite a file in the workspace.", parameters: object({ path: text("Relative path"), content: text("Full file content") }), mutates: true, risky: true },
  { name: "run_command", description: "Run a shell command in the isolated sandbox (no network). The working directory is the workspace.", parameters: object({ command: text("Shell command") }), mutates: true, risky: true },
  { name: "web_search", description: "Search the web. Results are numbered; cite them as [n].", parameters: object({ query: text("Search query") }), mutates: false, risky: true },
];

export function availableTools(ctx: Context, policy: ApprovalPolicy): Tool[] {
  return TOOLS.filter((t) =>
    (policy !== "readonly" || !t.mutates) && (t.name !== "web_search" || ctx.config.tavilyApiKey));
}

function stringArg(input: Record<string, unknown>, name: string): string {
  const value = input[name];
  if (typeof value !== "string") throw new AppError(400, "invalid_tool_input", `Missing string argument "${name}".`);
  return value;
}

const clip = (value: string) =>
  value.length > MAX_TOOL_OUTPUT ? `${value.slice(0, MAX_TOOL_OUTPUT)}\n[output truncated]` : value;

async function webSearch(ctx: Context, query: string, signal: AbortSignal): Promise<string> {
  const response = await ctx.fetcher("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ctx.config.tavilyApiKey}` },
    body: JSON.stringify({ query, max_results: 5 }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!response.ok) throw new Error(`Search failed with status ${response.status}.`);
  const body = (await response.json()) as { results?: { title: string; url: string; content: string }[] };
  if (!body.results?.length) return "No results.";
  return body.results.map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.content}`).join("\n\n");
}

export async function executeTool(
  ctx: Context,
  conversationId: string,
  name: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
  onOutput: (chunk: string) => void,
): Promise<{ output: string; failed: boolean }> {
  const root = await ensureWorkspace(ctx, conversationId);
  switch (name) {
    case "list_files": {
      const files = await listFiles(root);
      return { output: clip(files.map((f) => `${f.path} (${f.size} bytes)`).join("\n") || "The workspace is empty."), failed: false };
    }
    case "read_file":
      return { output: clip((await readWorkspaceFile(root, stringArg(input, "path"))).toString("utf8")), failed: false };
    case "write_file": {
      const path = stringArg(input, "path");
      const content = stringArg(input, "content");
      await writeWorkspaceFile(root, path, Buffer.from(content));
      return { output: `Wrote ${Buffer.byteLength(content)} bytes to ${path}.`, failed: false };
    }
    case "run_command": {
      let output = "";
      let failed = false;
      await runCommand(ctx.config.runnerSocket, conversationId, stringArg(input, "command"), (event) => {
        if (event.type === "output") { output += event.chunk; onOutput(event.chunk); return; }
        failed = event.type === "error" || event.exitCode !== 0;
        output += event.type === "error"
          ? `\n[sandbox error: ${event.code}]`
          : `\n[exit code ${event.exitCode ?? "none"}${event.timedOut ? ", timed out" : ""}${event.truncated ? ", output truncated" : ""}]`;
      }, signal);
      return { output: clip(output), failed };
    }
    case "web_search":
      return { output: clip(await webSearch(ctx, stringArg(input, "query"), signal)), failed: false };
    default:
      throw new AppError(400, "invalid_tool_input", `Unknown tool "${name}".`);
  }
}
