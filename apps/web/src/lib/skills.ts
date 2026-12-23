/** Installed and available skills, as the server reports them. */
import { useEffect, useSyncExternalStore } from "react";
import { api, toBase64, ApiError } from "./api";
import type { Skill } from "./types";

export interface InstalledSkill { pack: string; folder: string; description: string }
export interface SkillState { packs: Skill[]; skills: InstalledSkill[]; loaded: boolean; busy: Record<string, boolean> }

let state: SkillState = { packs: [], skills: [], loaded: false, busy: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<SkillState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export async function refreshSkills() {
  const data = await api<{ packs: Skill[]; skills: InstalledSkill[] }>("/api/skills");
  set({ ...data, loaded: true });
}

export function useSkills(): SkillState {
  const value = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
  useEffect(() => {
    if (!state.loaded) void refreshSkills().catch(() => {});
  }, []);
  return value;
}

const MESSAGES: Record<string, string> = {
  invalid_repo_url: "Enter a public https repository link, for example https://github.com/owner/repo.",
  no_skills_found: "No SKILL.md file was found there.",
  skill_install_failed: "The download failed. Check that the repository exists and is public, and that the server can reach it.",
  skill_too_large: "That skill is too large.",
  skill_busy: "That skill is already being installed.",
  invalid_skill_file: "Upload a SKILL.md file or a .zip that contains one.",
  rate_limited: "Too many requests. Try again in a minute.",
};
export const skillError = (error: unknown) =>
  error instanceof ApiError && MESSAGES[error.code] ? [MESSAGES[error.code], error.detail].filter(Boolean).join(" ") : "Something went wrong.";

async function change<T>(key: string, action: () => Promise<T>): Promise<T> {
  set({ busy: { ...state.busy, [key]: true } });
  try {
    return await action();
  } finally {
    await refreshSkills().catch(() => {});
    set({ busy: { ...state.busy, [key]: false } });
  }
}

export interface Installed { id: string; name: string; skills: number }
export const installPack = (id: string) => change(id, () => api<Installed>("/api/skills/install", "POST", { id }));
export const installLink = (url: string) => change("link", () => api<Installed>("/api/skills/install", "POST", { url }));
export const uploadSkill = (file: File) => change("upload", async () => api<Installed>("/api/skills/upload", "POST", { name: file.name, data: await toBase64(file) }));
export const uninstallPack = (id: string) => change(id, () => api<{ ok: boolean }>(`/api/skills/${encodeURIComponent(id)}`, "DELETE"));

/* ── "/name" commands ── */

export interface Command { name: string; pack: string; description: string }

/** Each installed skill by the shortest name that is unambiguous. */
export function commands(skills: InstalledSkill[]): Command[] {
  const count = new Map<string, number>();
  for (const s of skills) count.set(s.folder.toLowerCase(), (count.get(s.folder.toLowerCase()) ?? 0) + 1);
  return skills.map((s) => ({ name: count.get(s.folder.toLowerCase())! > 1 ? `${s.pack}/${s.folder}` : s.folder, pack: s.pack, description: s.description }));
}

/** Higher is better; 0 means no match. */
export function score(query: string, name: string, description = ""): number {
  const q = query.toLowerCase();
  const n = name.toLowerCase();
  if (!q) return 1;
  if (n === q) return 1000;
  if (n.startsWith(q)) return 800 - n.length;
  if (n.includes(q)) return 600 - n.length;
  let at = 0;
  for (const letter of n) if (letter === q[at]) at++;
  if (at === q.length) return 300 - n.length;
  return q.length > 2 && description.toLowerCase().includes(q) ? 10 : 0;
}

/** Splits text so that the "/name"s of installed skills can be coloured. */
export function splitSkills(text: string, skills: InstalledSkill[]): { text: string; skill: boolean }[] {
  const valid = new Set(skills.flatMap((s) => [s.folder.toLowerCase(), `${s.pack}/${s.folder}`.toLowerCase()]));
  const parts: { text: string; skill: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(/(^|\s)\/([\w./:-]+)/g)) {
    const name = match[2]!.replace(/[.:]+$/, "");
    if (!valid.has(name.toLowerCase())) continue;
    const start = match.index + match[1]!.length;
    parts.push({ text: text.slice(last, start), skill: false }, { text: `/${name}`, skill: true });
    last = start + name.length + 1;
  }
  parts.push({ text: text.slice(last), skill: false });
  return parts.filter((p) => p.text);
}
