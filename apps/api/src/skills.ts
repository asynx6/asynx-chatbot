/**
 * The built-in skills (skills/<pack>/<skill>/SKILL.md). They were written for coding
 * agents such as Claude Code, so they are loaded on demand, with a note that maps
 * that environment onto the tools available here.
 */
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

interface Pack { id: string; name: string; description: string; limits?: string; always?: string }
interface Entry { pack: Pack; id: string; folder: string; name: string; description: string; files: string[] }

const MAX_SKILL = 40_000;
const ROOT = path.resolve("skills");

function frontmatter(source: string, key: string): string {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? "";
  const match = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, "m").exec(header)?.[1] ?? "";
  return match.replace(/^[|>][+-]?/, "").replace(/\s+/g, " ").trim().replace(/^(["'])(.*)\1$/, "$2");
}

let cache: { packs: Pack[]; skills: Entry[] } | undefined;

export function library() {
  if (cache) return cache;
  const packs = JSON.parse(readFileSync(path.join(ROOT, "packs.json"), "utf8")) as Pack[];
  const skills = packs.flatMap((pack) => readdirSync(path.join(ROOT, pack.id), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e): Entry => {
      const dir = path.join(ROOT, pack.id, e.name);
      const source = readFileSync(path.join(dir, "SKILL.md"), "utf8");
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => path.relative(dir, path.join(f.parentPath, f.name)))
        .sort();
      return { pack, id: `${pack.id}/${e.name}`, folder: e.name, name: frontmatter(source, "name") || e.name, description: frontmatter(source, "description"), files };
    }));
  return (cache = { packs, skills });
}

const installed = (packIds: string[]) => library().skills.filter((s) => packIds.includes(s.pack.id));

/** Accepts "pack/skill", a skill's name, or its folder name. */
function resolve(name: string, packIds: string[]): Entry | undefined {
  const wanted = name.trim().replace(/^\//, "").toLowerCase();
  const all = installed(packIds);
  return all.find((s) => s.id.toLowerCase() === wanted)
    ?? all.find((s) => s.folder.toLowerCase() === wanted || s.name.toLowerCase() === wanted);
}

export function findSkills(query: string, packIds: string[], limit = 12): string {
  const words = [...new Set(query.toLowerCase().match(/[a-z0-9+#]{2,}/g) ?? [])];
  const found = installed(packIds)
    .map((s) => {
      const name = `${s.id} ${s.name}`.toLowerCase();
      const text = s.description.toLowerCase();
      return { s, score: words.reduce((n, w) => n + (name.includes(w) ? 4 : 0) + (text.includes(w) ? 1 : 0), 0) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.s.id.localeCompare(b.s.id))
    .slice(0, limit);
  return found.map(({ s }) => `${s.id} — ${s.description.slice(0, 240)}`).join("\n")
    || "No installed skill matches. Try other keywords in English.";
}

async function render(skill: Entry, file: string): Promise<string> {
  const body = await readFile(path.join(ROOT, skill.id, file), "utf8");
  const text = body.length > MAX_SKILL ? `${body.slice(0, MAX_SKILL)}\n[truncated]` : body;
  if (file !== "SKILL.md") return text;
  const others = skill.files.filter((f) => f !== "SKILL.md");
  return [
    `Skill ${skill.id}. It was written for a coding agent such as Claude Code; adapt it as follows.`,
    "Read = read_file, Write/Edit = write_file (send the whole file), Bash/Glob/Grep = run_command, WebSearch = web_search, WebFetch = open_url, Skill = read_skill. Use only tools you were actually given; if one is missing (command and file tools need Agent mode), say what the user should switch on. There are no subagents, hooks, slash commands or MCP servers, and the command sandbox has no network.",
    skill.pack.limits ?? "",
    `In the command sandbox this skill's folder is /opt/skills/${skill.id} (read-only); use that path for its scripts and data.`,
    others.length ? `Other files, readable with read_skill(name, file): ${others.slice(0, 60).join(", ")}` : "",
    "",
    text,
  ].filter((line, i) => line || i === 5).join("\n");
}

export async function readSkill(name: string, file: string | undefined, packIds: string[]): Promise<{ output: string; failed: boolean }> {
  const skill = resolve(name, packIds);
  if (!skill) return { output: `No installed skill is called "${name}". Use find_skills.`, failed: true };
  const wanted = file || "SKILL.md";
  // Only files listed at load time can be read, so a path cannot leave the skill's folder.
  if (!skill.files.includes(wanted)) return { output: `"${wanted}" is not a file of ${skill.id}.`, failed: true };
  return { output: await render(skill, wanted), failed: false };
}

/**
 * Skills that go straight into the instructions: the ones marked "always", and any the
 * user names, so that they also work with models that cannot call tools.
 */
export async function directSkills(message: string, packIds: string[]): Promise<{ id: string; text: string }[]> {
  const chosen = new Map<string, Entry>();
  for (const pack of library().packs) {
    const skill = pack.always && packIds.includes(pack.id) ? resolve(`${pack.id}/${pack.always}`, packIds) : undefined;
    if (skill) chosen.set(skill.id, skill);
  }
  // "/name", "skill name" or "name skill"
  const named = [...message.matchAll(/(?:^|\s)\/([\w:/-]{3,80})|\bskill[ :]+([\w:/-]{3,80})|([\w:/-]{3,80})[ ]+skill\b/gi)]
    .map((m) => resolve(m[1] ?? m[2] ?? m[3]!, packIds))
    .filter((s): s is Entry => s !== undefined);
  for (const skill of named.slice(0, 2)) chosen.set(skill.id, skill);
  return Promise.all([...chosen.values()].map(async (s) => ({ id: s.id, text: await render(s, "SKILL.md") })));
}

export function skillIndex(packIds: string[]): string {
  const { packs, skills } = library();
  const lines = packs.filter((p) => packIds.includes(p.id)).map((pack) => {
    const own = skills.filter((s) => s.pack.id === pack.id);
    const names = own.length <= 20 ? `: ${own.map((s) => s.folder).join(", ")}` : "";
    return `- ${pack.id} (${own.length} skill${own.length === 1 ? "" : "s"}) ${pack.description}${names}`;
  });
  return lines.length
    ? `Installed skills (expert instructions you can load):\n${lines.join("\n")}\nWhen a task matches one, load it with read_skill before answering (use find_skills to search the large packs) and follow it. Do not load skills for small talk or simple questions.`
    : "";
}
