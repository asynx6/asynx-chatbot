export class ApiError extends Error {
  constructor(public code: string, public status = 0) {
    super(code);
  }
}

const HEADERS = { "x-requested-with": "asynxchat" };

// Only used when the server runs with SESSION_HEADER=true, for embeds that drop cookies.
const TOKEN_KEY = "asx_session";
let sessionToken: string | null = null;
try {
  sessionToken = sessionStorage.getItem(TOKEN_KEY);
} catch {
  // Storage is blocked: the token then lives until the page is reloaded.
}

function keepToken(token: string) {
  sessionToken = token;
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Kept in memory only.
  }
}

async function send(url: string, method: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      credentials: "same-origin",
      headers: { ...HEADERS, ...(sessionToken && { "x-session-token": sessionToken }), ...(body !== undefined && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("network");
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { code?: string };
    throw new ApiError(data.code ?? "internal_error", response.status);
  }
  return response;
}

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const data = (await (await send(url, method, body)).json()) as T & { sessionToken?: string };
  if (data.sessionToken) keepToken(data.sessionToken);
  return data;
}

async function blobOf(url: string): Promise<Blob> {
  return (await send(url, "GET")).blob();
}

/** Image source for a protected file. Plain URLs cannot carry the session header. */
export async function imageSource(url: string): Promise<string> {
  if (!sessionToken) return url;
  const blob = await blobOf(url);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Download links are navigations, so in header mode they are fetched and saved from memory.
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[download][href^="/api/"]');
  if (!link || !sessionToken) return;
  event.preventDefault();
  const url = new URL(link.href);
  const name = link.download || (url.searchParams.get("path")?.split("/").pop() ?? `conversation.${url.searchParams.get("format") ?? "txt"}`);
  void blobOf(url.pathname + url.search).then((blob) => {
    const save = document.createElement("a");
    save.href = URL.createObjectURL(blob);
    save.download = name;
    save.click();
    setTimeout(() => URL.revokeObjectURL(save.href), 10_000);
  });
});

/** POSTs and reads a server-sent event stream until the server closes it. */
export async function stream<T>(url: string, body: unknown, onEvent: (event: T) => void, signal?: AbortSignal): Promise<void> {
  const response = await send(url, "POST", body, signal);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      if (frame.startsWith("data: ")) onEvent(JSON.parse(frame.slice(6)) as T);
    }
  }
}
