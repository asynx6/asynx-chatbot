/** Where commands run: the isolated sandbox, or directly on this computer (TERMINAL_MODE=host). */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Config } from "./config.js";
import { runCommand } from "./runner-client.js";

const TIMEOUT_MS = 120_000;
const MAX_OUTPUT = 200_000;
const SECRETS = ["MASTER_KEY", "DATABASE_URL", "POSTGRES_PASSWORD", "TAVILY_API_KEY"];

export function terminalInfo(config: Config) {
  const shell = config.terminalMode === "sandbox" ? "sh" : process.platform === "win32" ? "PowerShell" : "bash";
  const system = process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux";
  return { mode: config.terminalMode, shell, system };
}

/** Told to the model, so that it writes commands for the right shell. */
export function describeShell(config: Config): string {
  return config.terminalMode === "host"
    ? `Run a ${terminalInfo(config).shell} command directly on the user's ${terminalInfo(config).system} computer, with network access. It starts in the workspace folder; each call is a new shell. Commands time out after ${TIMEOUT_MS / 1000} seconds.${process.platform === "win32" ? " Use `python` rather than `python3`." : ""}`
    : "Run a shell command in the isolated Linux sandbox (no network). It starts in the workspace folder; each call is a new shell.";
}

export interface CommandResult { output: string; code: number; cwd?: string }

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** Runs a command, starting in `cwd` if given, and reports the directory it ended in. */
export async function execute(config: Config, userId: string, workspace: string, command: string, signal: AbortSignal, cwd?: string): Promise<CommandResult> {
  return config.terminalMode === "host" ? onHost(cwd ?? workspace, command, signal) : inSandbox(config, userId, command, signal, cwd);
}

async function inSandbox(config: Config, userId: string, command: string, signal: AbortSignal, cwd?: string): Promise<CommandResult> {
  let output = "";
  let code = 1;
  // The trap reports the final directory even when the command calls `exit`.
  const script = `trap 'printf "\\036%s" "$PWD"' EXIT\n${cwd ? `cd ${quote(cwd)} 2>/dev/null || cd /workspace\n` : ""}${command}`;
  await runCommand(config.runnerSocket, userId, script, (event) => {
    if (event.type === "output") output += event.chunk;
    else if (event.type === "error") output += `\n[sandbox error: ${event.code}]`;
    else if (event.type === "exit") {
      code = event.exitCode ?? 137;
      if (event.timedOut) output += "\n[timed out]";
      if (event.truncated) output += "\n[output truncated]";
    }
  }, signal);
  const mark = output.lastIndexOf("\x1e");
  if (mark < 0) return { output, code };
  const rest = output.slice(mark + 1).split("\n");
  return { output: output.slice(0, mark) + rest.slice(1).join("\n"), code, cwd: rest[0] };
}

async function onHost(cwd: string, command: string, signal: AbortSignal): Promise<CommandResult> {
  const windows = process.platform === "win32";
  const temp = await mkdtemp(path.join(tmpdir(), "asx-sh-"));
  const after = path.join(temp, "cwd");
  const script = path.join(temp, windows ? "command.ps1" : "command.sh");
  try {
    // A script file avoids every quoting problem of passing the command as an argument.
    await writeFile(script, windows
      // The BOM makes Windows PowerShell read the file as UTF-8.
      ? `\uFEFF$ProgressPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\ntry {\n${command}\n$asxOk = $?\n} finally {\n(Get-Location).Path | Set-Content -Encoding UTF8 -LiteralPath '${after.replaceAll("'", "''")}'\n}\nif ($LASTEXITCODE) { exit $LASTEXITCODE }\nif (-not $asxOk) { exit 1 }\nexit 0\n`
      : `trap 'pwd > ${quote(after)}' EXIT\n${command}\n`);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !SECRETS.includes(name)));
    const child = windows
      ? spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
      : spawn("bash", [script], { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let output = "";
    let truncated = false;
    let timedOut = false;
    const kill = () => {
      if (child.pid === undefined || child.exitCode !== null) return;
      if (windows) spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
      else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already gone */
        }
      }
    };
    const collect = (chunk: string) => {
      if (output.length + chunk.length > MAX_OUTPUT) { truncated = true; kill(); }
      else output += chunk;
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    const timer = setTimeout(() => { timedOut = true; kill(); }, TIMEOUT_MS);
    signal.addEventListener("abort", kill, { once: true });
    const code = await new Promise<number>((resolve) => {
      child.on("error", (error) => { output += error.message; resolve(127); });
      // A background program may keep the pipes open after the shell has finished.
      child.on("exit", (status) => setTimeout(() => resolve(status ?? 137), 200));
    });
    clearTimeout(timer);
    signal.removeEventListener("abort", kill);
    child.stdout.destroy();
    child.stderr.destroy();
    if (timedOut) output += "\n[timed out]";
    if (truncated) output += "\n[output truncated]";
    const ended = (await readFile(after, "utf8").catch(() => "")).replace(/^\uFEFF/, "").trim();
    return { output: output.replaceAll("\r\n", "\n"), code, ...(ended && { cwd: ended }) };
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}
