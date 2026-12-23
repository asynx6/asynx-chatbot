/** The built-in skills. The server loads their instructions; see skills/packs.json. */
import packs from "../../../../skills/packs.json";
import type { Skill } from "./types";

/** Every built-in skill is installed until the user removes it. */
export function catalog(saved: Skill[] = []): Skill[] {
  return packs.map(({ id, name, category, icon, author, description, details, permissions }) => ({
    id, name, category, icon, author, description, details, permissions, version: "1.0.0",
    installed: saved.find((s) => s.id === id)?.installed ?? true,
  }));
}
