import { request } from "node:http";
import type { CommandEvent } from "../../../packages/shared/src/index.js";
import { AppError, notFound } from "./errors.js";

/** Streams newline-delimited events from the runner process over its Unix socket. */
function events(socketPath: string, path: string, body: unknown, onEvent: (event: CommandEvent) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (error?: string) => {
      if (error && !settled && !signal.aborted) onEvent({ type: "error", code: error });
      settled = true;
      resolve();
    };
    const req = request({ socketPath, path, method: "POST", signal }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return finish(res.statusCode === 429 ? "sandbox_busy" : "sandbox_unavailable");
      }
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line) onEvent(JSON.parse(line) as CommandEvent);
      });
      res.on("end", () => finish());
      res.on("error", () => finish("sandbox_unavailable"));
    });
    req.on("error", () => finish("sandbox_unavailable"));
    req.end(JSON.stringify(body));
  });
}

export const runCommand = (socketPath: string, workspaceId: string, command: string,
  onEvent: (event: CommandEvent) => void, signal: AbortSignal) =>
  events(socketPath, "/run", { workspaceId, command }, onEvent, signal);

export const runTerminal = (socketPath: string, workspaceId: string, size: { cols: number; rows: number },
  onEvent: (event: CommandEvent) => void, signal: AbortSignal) =>
  events(socketPath, "/terminals", { workspaceId, ...size }, onEvent, signal);

export function writeTerminal(socketPath: string, input: {
  workspaceId: string; terminalId: string; data?: string; cols?: number; rows?: number;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path: "/terminals/input", method: "POST" }, (res) => {
      res.resume();
      if (res.statusCode === 204) resolve();
      else reject(res.statusCode === 404 ? notFound() : new AppError(502, "sandbox_unavailable"));
    });
    req.on("error", () => reject(new AppError(502, "sandbox_unavailable")));
    req.end(JSON.stringify(input));
  });
}

/** Parses a document inside the sandbox, never in the API process. */
export async function extractDocument(socketPath: string, workspaceId: string, path: string, signal: AbortSignal) {
  let output = "";
  await events(socketPath, "/extract", { workspaceId, path }, (event) => {
    if (event.type === "output") output += event.chunk;
    if (event.type === "error") throw new AppError(502, event.code);
  }, signal);
  const line = output.split("\n").find((l) => l.startsWith("{"));
  const result = line ? (JSON.parse(line) as { text?: string; truncated?: boolean }) : {};
  if (result.text === undefined) throw new AppError(422, "parse_failed");
  return { text: result.text, truncated: Boolean(result.truncated) };
}

export const isDocument = (path: string) => /\.(pdf|docx|pptx|xlsx|zip)$/i.test(path);
