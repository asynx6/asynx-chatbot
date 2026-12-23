/**
 * Host-side access to sandbox workspaces.
 *
 * Code inside a sandbox can create symlinks that point anywhere, and it can swap
 * directories while the API is reading them. Every access therefore walks the path
 * one component at a time through directory descriptors with O_NOFOLLOW, so a
 * symlink is never followed out of the workspace. Linux only.
 */
import { constants } from "node:fs";
import { mkdir, open, readdir, lstat, rm, unlink, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import type { FileChange, FileEntry } from "../../../packages/shared/src/index.js";
import { AppError, notFound } from "./errors.js";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_WORKSPACE_BYTES = 100 * 1024 * 1024;
export const MAX_FILES = 2_000;
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

export function splitPath(relative: string): string[] {
  const parts = relative.split("/");
  const invalid =
    relative.length > 500 ||
    parts.some((p) => p === "" || p === "." || p === ".." || p.length > 200 || p.includes("\0"));
  if (invalid) throw new AppError(400, "invalid_path");
  return parts;
}

const via = (dir: FileHandle, name: string) => `/proc/self/fd/${dir.fd}/${name}`;

function mapFsError(error: unknown): never {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT") throw notFound();
  if (code === "ELOOP" || code === "ENOTDIR" || code === "EISDIR" || code === "ENXIO") throw new AppError(400, "invalid_path");
  throw error;
}

/** Runs `action` with a descriptor for the parent directory of `relative`. */
async function withParent<T>(root: string, relative: string, create: boolean,
  action: (parent: FileHandle, name: string) => Promise<T>): Promise<T> {
  const parts = splitPath(relative);
  const name = parts.pop()!;
  let dir = await open(root, DIR_FLAGS);
  try {
    for (const part of parts) {
      if (create) {
        await mkdir(via(dir, part)).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
      }
      const next = await open(via(dir, part), DIR_FLAGS);
      await dir.close();
      dir = next;
    }
    return await action(dir, name);
  } catch (error) {
    mapFsError(error);
  } finally {
    await dir.close();
  }
}

export async function readWorkspaceFile(root: string, relative: string, maxBytes = MAX_FILE_BYTES): Promise<Buffer> {
  return withParent(root, relative, false, async (parent, name) => {
    // O_NONBLOCK keeps a FIFO created by sandboxed code from hanging the API.
    const file = await open(via(parent, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile()) throw new AppError(400, "invalid_path");
      if (info.size > maxBytes) throw new AppError(413, "file_too_large");
      return await file.readFile();
    } finally {
      await file.close();
    }
  });
}

async function putFile(root: string, relative: string, data: Buffer, mode = 0o644): Promise<void> {
  await withParent(root, relative, true, async (parent, name) => {
    // Unlink first so that writing never goes through a symlink or hard link.
    await unlink(via(parent, name)).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    const file = await open(via(parent, name), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, mode);
    try {
      await file.writeFile(data);
    } finally {
      await file.close();
    }
  });
}

export async function writeWorkspaceFile(root: string, relative: string, data: Buffer): Promise<void> {
  if (data.length > MAX_FILE_BYTES) throw new AppError(413, "file_too_large");
  const others = (await listFiles(root)).filter((f) => f.path !== relative);
  if (others.length >= MAX_FILES || others.reduce((n, f) => n + f.size, data.length) > MAX_WORKSPACE_BYTES) {
    throw new AppError(413, "quota_exceeded");
  }
  await putFile(root, relative, data);
}

export async function deleteWorkspaceFile(root: string, relative: string): Promise<void> {
  await withParent(root, relative, false, (parent, name) => unlink(via(parent, name)));
}

/**
 * Lists regular files only; symlinks, sockets and FIFOs are ignored.
 * With `strict`, exceeding a limit is an error instead of a truncated list.
 */
export async function listFiles(root: string, strict = false): Promise<FileEntry[]> {
  const result: FileEntry[] = [];
  let visited = 0;
  const overLimit = () => {
    if (strict) throw new AppError(413, "quota_exceeded");
  };
  const walk = async (dir: FileHandle, prefix: string, depth: number): Promise<void> => {
    for (const entry of await readdir(`/proc/self/fd/${dir.fd}`, { withFileTypes: true })) {
      if (++visited > MAX_FILES * 5 || result.length >= MAX_FILES) return overLimit();
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      try {
        if (entry.isDirectory()) {
          if (depth >= 20) { overLimit(); continue; }
          const child = await open(via(dir, entry.name), DIR_FLAGS);
          try {
            await walk(child, relative, depth + 1);
          } finally {
            await child.close();
          }
        } else if (entry.isFile()) {
          const info = await lstat(via(dir, entry.name));
          result.push({ path: relative, size: info.size, modifiedAt: info.mtime.toISOString() });
        }
      } catch (error) {
        // The entry changed while a sandboxed command was running.
        if (!["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
  };
  const top = await open(root, DIR_FLAGS);
  try {
    await walk(top, "", 0);
  } finally {
    await top.close();
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

/** Copies every regular file, or fails: a partial snapshot would lose data on restore. */
async function copyWorkspace(from: string, to: string): Promise<void> {
  const files = await listFiles(from, true);
  if (files.reduce((n, f) => n + f.size, 0) > MAX_WORKSPACE_BYTES) throw new AppError(413, "quota_exceeded");
  await mkdir(to, { recursive: true });
  for (const file of files) {
    const { mode } = await lstat(path.join(from, file.path));
    await putFile(to, file.path, await readWorkspaceFile(from, file.path, MAX_WORKSPACE_BYTES), mode & 0o777);
  }
}

export const snapshot = copyWorkspace;

export async function restore(snapshotDir: string, root: string): Promise<void> {
  for (const entry of await readdir(root)) await rm(path.join(root, entry), { recursive: true, force: true });
  await copyWorkspace(snapshotDir, root);
}

/** Content sniffing by magic bytes. SVG and HTML are deliberately never treated as images. */
export function imageType(data: Buffer): string | null {
  if (data.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (data.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (data.subarray(0, 4).toString() === "GIF8") return "image/gif";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

const isBinary = (data: Buffer) => data.subarray(0, 8_000).includes(0);

/** Changes made to `root` since `snapshotDir` was taken. */
export async function compare(snapshotDir: string, root: string): Promise<FileChange[]> {
  const before = new Set((await listFiles(snapshotDir)).map((f) => f.path));
  const after = new Set((await listFiles(root)).map((f) => f.path));
  const changes: FileChange[] = [];
  for (const file of [...new Set([...before, ...after])].sort()) {
    const a = before.has(file) ? await readWorkspaceFile(snapshotDir, file, MAX_WORKSPACE_BYTES) : null;
    const b = after.has(file) ? await readWorkspaceFile(root, file, MAX_WORKSPACE_BYTES) : null;
    if (a && b && a.equals(b)) continue;
    const binary = [a, b].some((d) => d && (isBinary(d) || d.length > 300_000));
    changes.push({
      path: file,
      change: a === null ? "added" : b === null ? "removed" : "modified",
      diff: binary ? "" : createTwoFilesPatch(file, file, a?.toString("utf8") ?? "", b?.toString("utf8") ?? "", "", "", { context: 3 }),
    });
  }
  return changes;
}
