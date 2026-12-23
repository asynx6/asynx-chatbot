import type { Conversation, Language } from "../../../../packages/shared/src";

export function timeAgo(value: string, language: Language): string {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  if (seconds > -60) return relative.format(0, "second");
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), "minute");
  if (seconds > -86_400) return relative.format(Math.round(seconds / 3600), "hour");
  if (seconds > -7 * 86_400) return relative.format(Math.round(seconds / 86_400), "day");
  return new Date(value).toLocaleDateString(language, { month: "short", day: "numeric" });
}

export const formatDate = (value: string, language: Language) =>
  new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export type Bucket = "pinned" | "today" | "yesterday" | "week" | "older";

export function groupConversations(list: Conversation[]): [Bucket, Conversation[]][] {
  const start = new Date().setHours(0, 0, 0, 0);
  const day = 86_400_000;
  const groups: Record<Bucket, Conversation[]> = { pinned: [], today: [], yesterday: [], week: [], older: [] };
  for (const c of list) {
    const at = new Date(c.updatedAt).getTime();
    groups[c.pinned ? "pinned" : at >= start ? "today" : at >= start - day ? "yesterday" : at >= start - 7 * day ? "week" : "older"].push(c);
  }
  return (Object.entries(groups) as [Bucket, Conversation[]][]).filter(([, items]) => items.length);
}

/** Saves a same-origin file. In session-header mode the click handler in `api.ts` fetches it. */
export function downloadUrl(href: string, name = "") {
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}
