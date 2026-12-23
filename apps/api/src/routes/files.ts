import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ensureWorkspace, requireUser, type Context } from "../context.js";
import { AppError } from "../errors.js";
import { extractDocument, isDocument } from "../runner-client.js";
import { deleteWorkspaceFile, imageType, listFiles, readWorkspaceFile, setModified, splitPath, writeWorkspaceFile } from "../workspace.js";

/** Text is sent with the listing so the Files page can preview it without another request. */
const MAX_INLINE = 512 * 1024;
const MAX_INLINE_TOTAL = 4 * 1024 * 1024;

const MIME: Record<string, string> = {
  md: "text/markdown", txt: "text/plain", json: "application/json", csv: "text/csv", js: "text/javascript", ts: "text/typescript",
  tsx: "text/typescript", jsx: "text/javascript", css: "text/css", html: "text/html", py: "text/x-python", sh: "text/x-shellscript",
  yml: "text/yaml", yaml: "text/yaml", xml: "text/xml", sql: "text/x-sql", log: "text/plain", toml: "text/plain", env: "text/plain",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf", zip: "application/zip",
};

const nameQuery = (query: unknown) => z.object({ name: z.string().min(1).max(500) }).parse(query).name;

export async function fileRoutes(app: FastifyInstance, ctx: Context) {
  app.get("/api/files", async (request) => {
    const root = await ensureWorkspace(ctx, requireUser(request).id);
    let budget = MAX_INLINE_TOTAL;
    const out = [];
    for (const file of await listFiles(root)) {
      const type = MIME[file.path.split(".").at(-1)!.toLowerCase()] ?? "application/octet-stream";
      let content: string | undefined;
      if (!type.startsWith("image/") && file.size <= Math.min(MAX_INLINE, budget)) {
        const data = await readWorkspaceFile(root, file.path).catch(() => null);
        if (data && !data.subarray(0, 8_000).includes(0)) {
          content = data.toString("utf8");
          budget -= data.length;
        }
      }
      out.push({ name: file.path, size: file.size, type: content !== undefined && type === "application/octet-stream" ? "text/plain" : type,
        modified: Date.parse(file.modifiedAt), content });
    }
    return out;
  });

  // Only sniffed images are served with their own type; anything else is an opaque download.
  app.get("/api/files/raw", async (request, reply) => {
    const root = await ensureWorkspace(ctx, requireUser(request).id);
    const data = await readWorkspaceFile(root, nameQuery(request.query));
    return reply.header("content-disposition", "attachment").type(imageType(data) ?? "application/octet-stream").send(data);
  });

  app.put("/api/files", { bodyLimit: 8 * 1024 * 1024 }, async (request) => {
    const root = await ensureWorkspace(ctx, requireUser(request).id);
    const { name, data, modified } = z.object({ name: z.string().min(1).max(500), data: z.string(), modified: z.number().int().positive().optional() }).parse(request.body);
    await writeWorkspaceFile(root, name, Buffer.from(data, "base64"));
    if (modified) await setModified(root, name, new Date(modified));
    return { ok: true };
  });

  /** Text of a PDF or Office file attached to a chat. It is parsed in the sandbox and not kept. */
  app.post("/api/extract", { bodyLimit: 8 * 1024 * 1024 }, async (request) => {
    const user = requireUser(request);
    const { name, data } = z.object({ name: z.string().max(500).refine(isDocument), data: z.string() }).parse(request.body);
    const root = await ensureWorkspace(ctx, user.id);
    const temporary = `.attachment-${randomUUID()}.${name.split(".").at(-1)!.toLowerCase()}`;
    await writeWorkspaceFile(root, temporary, Buffer.from(data, "base64"));
    try {
      return { text: (await extractDocument(ctx.config.runnerSocket, user.id, temporary, AbortSignal.timeout(40_000))).text };
    } finally {
      await deleteWorkspaceFile(root, temporary);
    }
  });

  app.delete("/api/files", async (request) => {
    const root = await ensureWorkspace(ctx, requireUser(request).id);
    await deleteWorkspaceFile(root, nameQuery(request.query));
    return { ok: true };
  });

  app.post("/api/files/rename", async (request) => {
    const root = await ensureWorkspace(ctx, requireUser(request).id);
    const { from, to } = z.object({ from: z.string().min(1).max(500), to: z.string().min(1).max(500) }).parse(request.body);
    splitPath(to);
    if (from === to) return { ok: true };
    if ((await listFiles(root)).some((f) => f.path === to)) throw new AppError(409, "file_exists");
    await writeWorkspaceFile(root, to, await readWorkspaceFile(root, from));
    await deleteWorkspaceFile(root, from);
    return { ok: true };
  });
}
