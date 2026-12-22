export class ApiError extends Error {
  constructor(public code: string, public status = 0) {
    super(code);
  }
}

const HEADERS = { "x-requested-with": "asynxchat" };

async function send(url: string, method: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      credentials: "same-origin",
      headers: { ...HEADERS, ...(body !== undefined && { "content-type": "application/json" }) },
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
  return (await send(url, method, body)).json() as Promise<T>;
}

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
