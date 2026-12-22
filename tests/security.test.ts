import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../apps/api/src/config.js";
import { decryptSecret, encryptSecret, hashPassword, verifyPassword } from "../apps/api/src/crypto.js";
import { createFetch, isBlockedAddress } from "../apps/api/src/ssrf.js";
import { compare, listFiles, readWorkspaceFile, restore, snapshot, writeWorkspaceFile } from "../apps/api/src/workspace.js";

describe("credentials", () => {
  const key = Buffer.alloc(32, 7);

  it("encrypts secrets bound to their record", () => {
    const sealed = encryptSecret(key, "sk-secret", "user:provider");
    expect(sealed).not.toContain("sk-secret");
    expect(decryptSecret(key, sealed, "user:provider")).toBe("sk-secret");
    expect(() => decryptSecret(key, sealed, "other:provider")).toThrow();
  });

  it("hashes passwords with a unique salt", async () => {
    const a = await hashPassword("correct horse battery");
    expect(a).not.toBe(await hashPassword("correct horse battery"));
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("wrong password!", a)).toBe(false);
  });

  it("requires an explicit master key in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/MASTER_KEY/);
    expect(() => loadConfig({ MASTER_KEY: "c2hvcnQ=" })).toThrow(/32 bytes/);
  });
});

describe("SSRF protection", () => {
  it.each(["127.0.0.1", "10.0.0.8", "172.20.1.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
    "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254"])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it("allows public addresses", () => {
    expect(isBlockedAddress("1.1.1.1")).toBe(false);
    expect(isBlockedAddress("2606:4700:4700::1111")).toBe(false);
  });

  it.each(["http://127.0.0.1:9999/x", "http://localhost:9999/x", "http://[::1]:9999/x", "http://2130706433/x"])(
    "refuses to connect to %s", async (url) => {
      await expect(createFetch(false)(url)).rejects.toMatchObject({ code: "blocked_address" });
    });
});

describe("workspace path safety", () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(path.join(tmpdir(), "asx-ws-"));
    root = path.join(base, "workspace");
    await mkdir(root);
    await writeFile(path.join(base, "secret.txt"), "host secret");
    await symlink(path.join(base, "secret.txt"), path.join(root, "file-link"));
    await symlink(base, path.join(root, "dir-link"));
  });
  afterAll(() => rm(base, { recursive: true, force: true }));

  it.each(["../secret.txt", "/etc/passwd", "a/../../secret.txt", "a//b", "", "."])("rejects %j", async (bad) => {
    await expect(readWorkspaceFile(root, bad)).rejects.toMatchObject({ code: "invalid_path" });
  });

  it("does not follow symlinks created inside the sandbox", async () => {
    await expect(readWorkspaceFile(root, "file-link")).rejects.toMatchObject({ code: "invalid_path" });
    await expect(readWorkspaceFile(root, "dir-link/secret.txt")).rejects.toMatchObject({ code: "invalid_path" });
    await expect(writeWorkspaceFile(root, "dir-link/secret.txt", Buffer.from("x"))).rejects.toMatchObject({ code: "invalid_path" });
    await writeWorkspaceFile(root, "file-link", Buffer.from("replaced"));
    expect(await readFile(path.join(base, "secret.txt"), "utf8")).toBe("host secret");
  });

  it("snapshots, diffs and restores", async () => {
    await writeWorkspaceFile(root, "src/a.txt", Buffer.from("one\n"));
    const saved = path.join(base, "snapshot");
    await snapshot(root, saved);
    await writeWorkspaceFile(root, "src/a.txt", Buffer.from("two\n"));
    await writeWorkspaceFile(root, "new.txt", Buffer.from("new\n"));
    const changes = await compare(saved, root);
    expect(changes.map((c) => [c.path, c.change])).toEqual([["new.txt", "added"], ["src/a.txt", "modified"]]);
    expect(changes[1]!.diff).toContain("-one");
    expect(changes[1]!.diff).toContain("+two");
    await restore(saved, root);
    expect((await listFiles(root)).map((f) => f.path)).toEqual(["file-link", "src/a.txt"]);
    expect((await readWorkspaceFile(root, "src/a.txt")).toString()).toBe("one\n");
  });

  it("keeps large files and executable bits across a restore", async () => {
    const dir = path.join(base, "big");
    await mkdir(dir);
    await writeFile(path.join(dir, "large.bin"), Buffer.alloc(6 * 1024 * 1024, 1));
    await writeFile(path.join(dir, "run.sh"), "#!/bin/sh\n", { mode: 0o755 });
    await snapshot(dir, path.join(base, "big-snapshot"));
    await restore(path.join(base, "big-snapshot"), dir);
    expect((await stat(path.join(dir, "large.bin"))).size).toBe(6 * 1024 * 1024);
    expect((await stat(path.join(dir, "run.sh"))).mode & 0o111).not.toBe(0);
  });

  it("refuses to take a partial snapshot", async () => {
    let deep = path.join(base, "deep");
    const top = deep;
    for (let i = 0; i < 23; i++) deep = path.join(deep, "d");
    await mkdir(deep, { recursive: true });
    await writeFile(path.join(deep, "file"), "x");
    await expect(snapshot(top, path.join(base, "deep-snapshot"))).rejects.toMatchObject({ code: "quota_exceeded" });
  });
});
