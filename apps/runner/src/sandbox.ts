import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CommandEvent } from "../../../packages/shared/src/index.js";

export interface SandboxLimits {
  timeoutMs: number;
  maxOutputBytes: number;
}

export const DEFAULT_LIMITS: SandboxLimits = { timeoutMs: 60_000, maxOutputBytes: 200_000 };

/**
 * Runs a command in fresh Linux namespaces (see sandbox-init.sh).
 * The child receives a clean environment, no network and no capabilities.
 */
export async function runSandboxed(
  workspaceDir: string,
  command: string,
  onEvent: (event: CommandEvent) => void,
  signal?: AbortSignal,
  limits: SandboxLimits = DEFAULT_LIMITS,
  /** `stdin` feeds the command; `toolsDir` is mounted read-only at /opt/tools, `skillsDir` at /opt/skills. */
  extra: { stdin?: Readable; toolsDir?: string; skillsDir?: string } = {},
): Promise<void> {
  if (signal?.aborted) return;
  const root = await mkdtemp(path.join(tmpdir(), "asx-root-"));
  const child = spawn(
    "unshare",
    ["--user", "--map-root-user", "--mount", "--pid", "--net", "--ipc", "--uts", "--fork", "--kill-child",
      "--", "/bin/sh", path.resolve("apps/runner/sandbox-init.sh"), workspaceDir, root, command, extra.toolsDir ?? "", extra.skillsDir ?? ""],
    { env: { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" }, stdio: [extra.stdin ? "pipe" : "ignore", "pipe", "pipe"], detached: true },
  );
  if (extra.stdin && child.stdin) {
    child.stdin.on("error", () => {}); // the command may exit before reading everything
    extra.stdin.pipe(child.stdin);
  }

  let size = 0;
  let timedOut = false;
  let truncated = false;
  // SIGKILL on the process group; --kill-child then tears down the whole PID namespace.
  const kill = () => {
    if (child.pid === undefined || child.exitCode !== null) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  const timer = setTimeout(() => { timedOut = true; kill(); }, limits.timeoutMs);
  signal?.addEventListener("abort", kill, { once: true });

  const decoder = new StringDecoder("utf8"); // characters may be split across chunks
  const forward = (data: Buffer) => {
    const room = limits.maxOutputBytes - size;
    size += data.length;
    if (room > 0) onEvent({ type: "output", chunk: decoder.write(data.subarray(0, room)) });
    if (data.length > room && !truncated) { truncated = true; kill(); }
  };
  child.stdout!.on("data", forward);
  child.stderr!.on("data", forward);

  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    onEvent({ type: "exit", exitCode, timedOut, truncated });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", kill);
    await rmdir(root);
  }
}
