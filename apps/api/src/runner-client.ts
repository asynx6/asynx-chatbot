import { request } from "node:http";
import type { CommandEvent } from "../../../packages/shared/src/index.js";

/** Streams a sandboxed command from the runner process over its Unix socket. */
export function runCommand(
  socketPath: string,
  workspaceId: string,
  command: string,
  onEvent: (event: CommandEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (error?: string) => {
      if (error && !settled && !signal.aborted) onEvent({ type: "error", code: error });
      settled = true;
      resolve();
    };
    const req = request({ socketPath, path: "/run", method: "POST", signal }, (res) => {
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
    req.end(JSON.stringify({ workspaceId, command }));
  });
}
