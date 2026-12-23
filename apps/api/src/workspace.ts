/**
 * Host-side access to sandbox workspaces.
 *
 * Code inside a sandbox can create symlinks that point anywhere, and it can swap
 * directories while the API is reading them. Every access therefore walks the path
 * one component at a time through directory descriptors with O_NOFOLLOW, so a
 * symlink is never followed out of the workspace.
 *
 * Without /proc (Windows, macOS) there is no sandbox either (TERMINAL_MODE=host),
 * and paths are only checked to stay inside the workspace.
 */
import { constants } from "node:fs";
import { mkdir, open, readdir, readFile, realpath, lstat, lutimes, unlink, utimes, writeFile, type FileHandle } from "node:fs/promises";
import path from "node:path";
import type { FileEntry } from "../../../packages/shared/src/index.js";
import { AppError, notFound } from "./errors.js";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_WORKSPACE_BYTES = 100 * 1024 * 1024;
export const MAX_FILES = 2_000;
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const PORTABLE = process.platform !== "linux";

export function splitPath(relative: string): string[] {
  const parts = relative.split("/");
  const invalid =
    relative.length > 500 ||
    parts.some((p) => p === "" || p === "." || p === ".." || p.length > 200 || p.includes("\0") ||
      // On Windows these would name another drive or folder.
      (process.platform === "win32" && /[\\:]/.test(p)));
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

/** The real location of a workspace path, refusing links that lead outside. */
async function inside(root: string, relative: string, create = false): Promise<string> {
  const parts = splitPath(relative);
  const target = path.join(root, ...parts);
  if (create) await mkdir(path.dirname(target), { recursive: true });
  const real = await realpath(path.dirname(target)).catch(mapFsError);
  const base = await realpath(root);
  if (real !== base && !real.startsWith(base + path.sep)) throw new AppError(400, "invalid_path");
  return path.join(real, parts.at(-1)!);
}

export async function readWorkspaceFile(root: string, relative: string, maxBytes = MAX_FILE_BYTES): Promise<Buffer> {
  if (PORTABLE) {
    const file = await inside(root, relative);
    const info = await lstat(file).catch(mapFsError);
    if (!info.isFile()) throw new AppError(400, "invalid_path");
    if (info.size > maxBytes) throw new AppError(413, "file_too_large");
    return readFile(file);
  }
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
  if (PORTABLE) {
    const file = await inside(root, relative, true);
    await unlink(file).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    return writeFile(file, data, { mode, flag: "wx" }).catch(mapFsError);
  }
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

export async function setModified(root: string, relative: string, time: Date): Promise<void> {
  if (PORTABLE) return utimes(await inside(root, relative), time, time).catch(mapFsError);
  await withParent(root, relative, false, (parent, name) => lutimes(via(parent, name), time, time));
}

export async function deleteWorkspaceFile(root: string, relative: string): Promise<void> {
  if (PORTABLE) return unlink(await inside(root, relative)).catch(mapFsError);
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
  if (PORTABLE) {
    for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (result.length >= MAX_FILES) { overLimit(); break; }
      const full = path.join(entry.parentPath, entry.name);
      const info = await lstat(full).catch(() => null);
      if (info) result.push({ path: path.relative(root, full).split(path.sep).join("/"), size: info.size, modifiedAt: info.mtime.toISOString() });
    }
    return result.sort((a, b) => a.path.localeCompare(b.path));
  }
  const top = await open(root, DIR_FLAGS);
  try {
    await walk(top, "", 0);
  } finally {
    await top.close();
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

/** Content sniffing by magic bytes. SVG and HTML are deliberately never treated as images. */
export function imageType(data: Buffer): string | null {
  if (data.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (data.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (data.subarray(0, 4).toString() === "GIF8") return "image/gif";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}
