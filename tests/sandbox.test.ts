import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runSandboxed, type SandboxLimits } from "../apps/runner/src/sandbox.js";

let workspace: string;
let outside: string;
beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), "asx-sbx-"));
  outside = await mkdtemp(path.join(tmpdir(), "asx-outside-"));
  await writeFile(path.join(outside, "secret"), "host secret");
});
afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

async function run(command: string, limits?: SandboxLimits, signal?: AbortSignal) {
  let output = "";
  let exit: { exitCode: number | null; timedOut: boolean; truncated: boolean } | undefined;
  await runSandboxed(workspace, command, (e) => {
    if (e.type === "output") output += e.chunk;
    if (e.type === "exit") exit = e;
  }, signal, limits);
  return { output, ...exit! };
}

describe("sandbox isolation", () => {
  it("can read and write its own workspace", async () => {
    const result = await run("pwd && echo data > made.txt && cat made.txt");
    expect(result).toMatchObject({ exitCode: 0, output: "/workspace\ndata\n" });
    expect(await readFile(path.join(workspace, "made.txt"), "utf8")).toBe("data\n");
  });

  it("cannot see host files", async () => {
    const result = await run(`cat ${outside}/secret; ls /home; cat /etc/shadow`);
    expect(result.output).not.toContain("host secret");
    expect(result.exitCode).not.toBe(0);
  });

  it("has a read-only root and no host environment", async () => {
    process.env.ASX_TEST_SECRET = "do-not-leak";
    const result = await run("touch /usr/x; touch /x; env");
    delete process.env.ASX_TEST_SECRET;
    expect(result.output.match(/Read-only file system/g)).toHaveLength(2);
    expect(result.output).not.toContain("do-not-leak");
  });

  it("holds no capabilities and cannot create namespaces", async () => {
    const result = await run("grep -E '^Cap(Eff|Prm|Bnd)' /proc/self/status; grep NoNewPrivs /proc/self/status; unshare -U true || echo blocked");
    expect(result.output.match(/0000000000000000/g)).toHaveLength(3);
    expect(result.output).toMatch(/NoNewPrivs:\s+1/);
    expect(result.output).toContain("blocked");
  });

  it("has no network and sees only its own processes", async () => {
    const result = await run(
      `node -e "require('net').connect(443,'1.1.1.1').on('error',e=>console.log(e.code))"; ps -e --no-headers | wc -l`);
    expect(result.output).toContain("ENETUNREACH");
    expect(Number(result.output.trim().split("\n").at(-1))).toBeLessThan(6);
  });

  it("enforces time and output limits", async () => {
    const slow = await run("sleep 30", { timeoutMs: 500, maxOutputBytes: 100 });
    expect(slow.timedOut).toBe(true);
    const loud = await run("yes", { timeoutMs: 5_000, maxOutputBytes: 100 });
    expect(loud.truncated).toBe(true);
    expect(loud.output).toHaveLength(100);
  });

  it("kills background processes when the command is cancelled", async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 500);
    await run("(sleep 1.5; echo late > survivor) & sleep 30", undefined, abort.signal);
    await new Promise((r) => setTimeout(r, 1_500));
    await expect(readFile(path.join(workspace, "survivor"))).rejects.toThrow();
  });
});
