import type { Conversation } from "./types";

export function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function duration(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

export function groupConversations(list: Conversation[]): { label: string; items: Conversation[] }[] {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const d0 = startOfDay.getTime();
  const day = 86400000;
  const buckets: Record<string, Conversation[]> = { Pinned: [], Today: [], Yesterday: [], "Previous 7 days": [], Older: [] };
  for (const c of sorted) {
    if (c.pinned) buckets.Pinned.push(c);
    else if (c.updatedAt >= d0) buckets.Today.push(c);
    else if (c.updatedAt >= d0 - day) buckets.Yesterday.push(c);
    else if (c.updatedAt >= d0 - 7 * day) buckets["Previous 7 days"].push(c);
    else buckets.Older.push(c);
  }
  return Object.entries(buckets)
    .filter(([, v]) => v.length)
    .map(([label, items]) => ({ label, items }));
}

export function download(name: string, content: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function conversationToMarkdown(c: Conversation): string {
  return `# ${c.title}\n\n` + c.messages.map((m) => `### ${m.role === "user" ? "You" : "Assistant"}\n\n${m.content}\n`).join("\n");
}
