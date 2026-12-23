/** Types shared by the API and the sandbox runner. */
export type CommandEvent =
  | { type: "output"; chunk: string }
  | { type: "ready"; terminalId: string }
  | { type: "exit"; exitCode: number | null; timedOut: boolean; truncated: boolean }
  | { type: "error"; code: string };

export interface FileEntry { path: string; size: number; modifiedAt: string }
