/** Connection to the Autonix server: session, saved state, files and event streams. */

export interface ServerFile {
  name: string;
  size: number;
  type: string;
  modified: number;
  content?: string;
}

export const server: {
  webSearch: boolean;
  terminal: { mode: "sandbox" | "host"; shell: string; system: string };
  stdioMcp: boolean;
  state: { settings?: unknown; chats?: unknown; workspace?: unknown };
  files: ServerFile[];
} = { webSearch: false, terminal: { mode: "sandbox", shell: "sh", system: "Linux" }, stdioMcp: false, state: {}, files: [] };

const TOKEN = "asynx.session";

export function headers(json = false): Record<string, string> {
  let token: string | null = null;
  try {
    token = localStorage.getItem(TOKEN);
  } catch {
    /* storage unavailable: the cookie is used */
  }
  return { "x-requested-with": "asynxchat", ...(json && { "content-type": "application/json" }), ...(token && { "x-session-token": token }) };
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public detail?: string) {
    super(code);
  }
}

export async function request(path: string, method = "GET", body?: unknown, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, { ...init, method, headers: headers(body !== undefined), body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, body.code ?? "request_failed", body.detail);
  }
  return res;
}

export const api = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => (await request(path, method, body)).json() as Promise<T>;

/** Calls `on` for every server-sent event until the stream ends. */
async function readStream<T>(res: Response, on: (event: T) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) if (frame.startsWith("data: ")) on(JSON.parse(frame.slice(6)) as T);
  }
}

/** POSTs and calls `on` for every server-sent event until the stream ends. */
export async function stream<T>(path: string, body: unknown, signal: AbortSignal, on: (event: T) => void): Promise<void> {
  await readStream(await request(path, "POST", body, { signal }), on);
}

/** GETs a server-sent event stream. */
export async function streamGet<T>(path: string, signal: AbortSignal, on: (event: T) => void): Promise<void> {
  await readStream(await request(path, "GET", undefined, { signal }), on);
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/* ── saved state ── */

const pending = new Map<string, unknown>();
let timer: number | undefined;

function flush(keepalive = false) {
  window.clearTimeout(timer);
  for (const [key, value] of pending) {
    pending.delete(key);
    void request(`/api/state/${key}`, "PUT", value, { keepalive }).catch(() => {
      // Try again with the next change unless something newer is already queued.
      if (!pending.has(key)) pending.set(key, value);
    });
  }
}

export function save(key: "settings" | "chats" | "workspace", value: unknown) {
  pending.set(key, value);
  window.clearTimeout(timer);
  timer = window.setTimeout(flush, 400);
}

window.addEventListener("pagehide", () => flush(true));

export async function bootstrap() {
  const session = await api<{ webSearch: boolean; terminal: typeof server.terminal; stdioMcp: boolean; sessionToken?: string }>("/api/session", "POST", {});
  if (session.sessionToken) {
    try {
      localStorage.setItem(TOKEN, session.sessionToken);
    } catch {
      /* storage unavailable */
    }
  }
  server.webSearch = session.webSearch;
  server.terminal = session.terminal;
  server.stdioMcp = session.stdioMcp;
  server.state = await api<typeof server.state>("/api/state");
  server.files = await api<ServerFile[]>("/api/files");
}
