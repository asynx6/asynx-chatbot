/**
 * Skills are SKILL.md folders, installed per user under data/skills/<user>/<pack>/ by
 * cloning a repository or uploading files. They were mostly written for coding agents
 * such as Claude Code, so they are loaded on demand with a note that maps that
 * environment onto the tools available here.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { unzipSync } from "fflate";
import type { Config } from "./config.js";
import { AppError, notFound } from "./errors.js";
import { CATALOG, type CatalogEntry } from "./skill-catalog.js";
import { isBlockedAddress } from "./ssrf.js";

export interface SkillMeta { folder: string; dir: string; name: string; description: string; files: string[] }
export interface Pack {
  id: string; name: string; description: string; details: string; category: string; icon: string; author: string;
  permissions: string[]; repo?: string; commit?: string; limits?: string; always?: string; skills: SkillMeta[];
}

const META = ".asx.json";
const MAX_SKILL = 40_000;
const MAX_SKILLS = 2_000;
const MAX_PACK_BYTES = 400 * 1024 * 1024;
const MAX_UPLOAD_UNPACKED = 50 * 1024 * 1024;

export const skillsDir = (config: Config, userId: string) => path.join(config.dataDir, "skills", userId);

/** The directory as commands see it: mounted read-only in the sandbox, or the real folder. */
const visibleDir = (config: Config, userId: string) =>
  config.terminalMode === "host" ? skillsDir(config, userId).replaceAll("\\", "/") : "/opt/skills";

export async function installedPacks(config: Config, userId: string): Promise<Pack[]> {
  const root = skillsDir(config, userId);
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const packs = await Promise.all(entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) =>
    readFile(path.join(root, e.name, META), "utf8").then((text) => JSON.parse(text) as Pack, () => null)));
  return packs.filter((p): p is Pack => p !== null).sort((a, b) => a.id.localeCompare(b.id));
}

/* ── installing ── */

function frontmatter(source: string, key: string): string {
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? "";
  const match = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, "m").exec(header)?.[1] ?? "";
  return match.replace(/^[|>][+-]?/, "").replace(/\s+/g, " ").trim().replace(/^(["'])(.*)\1$/, "$2");
}

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-._]+|[-._]+$/g, "").slice(0, 60) || "skill";

/**
 * Chooses the folders that hold skills from a list of repository paths. Repositories often
 * repeat a skill for several tools, so each folder name is taken once, from the best place.
 */
export function pickSkillDirs(files: string[], pattern?: string): string[] {
  const dirs = files.filter((f) => /(^|\/)SKILL\.md$/i.test(f)).map((f) => f.slice(0, -"SKILL.md".length).replace(/\/$/, ""))
    .filter((d) => !/(^|\/)(node_modules|tests?|fixtures|__tests__)(\/|$)/.test(d));
  if (pattern) {
    const regex = new RegExp(`^${pattern.replaceAll(".", "\\.").replaceAll("*", "[^/]+")}$`);
    const matched = dirs.filter((d) => regex.test(d));
    if (matched.length) return matched.sort();
  }
  const rank = (d: string) => (/^skills\//.test(d) ? 0 : /^plugins?\/.*skills\//.test(d) ? 1 : d === "" ? 2 : /(^|\/)skills\//.test(d) ? 3 : /(^|\/)(docs|examples)\//.test(d) ? 5 : 4);
  const best = new Map<string, string>();
  for (const dir of dirs.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b))) {
    const name = dir.split("/").at(-1) ?? "";
    if (!best.has(name)) best.set(name, dir);
  }
  // A SKILL.md at the root next to skills/ is usually a copy of one of them.
  if (best.size > 1) best.delete("");
  return [...best.values()].sort();
}

/** Lists a skill folder, never following links. */
async function walk(dir: string): Promise<{ files: string[]; bytes: number }> {
  const files: string[] = [];
  let bytes = 0;
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const relative = path.relative(dir, full).split(path.sep).join("/");
    if (relative.startsWith(".git/")) continue;
    bytes += (await lstat(full)).size;
    files.push(relative);
  }
  return { files: files.sort(), bytes };
}

async function describeSkills(root: string, dirs: string[], fallbackName: string): Promise<SkillMeta[]> {
  const taken = new Set<string>();
  const skills: SkillMeta[] = [];
  for (const dir of dirs.slice(0, MAX_SKILLS)) {
    const full = path.join(root, dir);
    const info = await lstat(path.join(full, "SKILL.md")).catch(() => null);
    if (!info?.isFile() || info.size > 1_000_000) continue;
    const source = await readFile(path.join(full, "SKILL.md"), "utf8");
    let folder = slug(dir.split("/").at(-1) || frontmatter(source, "name") || fallbackName);
    while (taken.has(folder)) folder += "-2";
    taken.add(folder);
    skills.push({ folder, dir, name: frontmatter(source, "name") || folder, description: frontmatter(source, "description").slice(0, 600), files: (await walk(full)).files.slice(0, 500) });
  }
  return skills;
}

function run(command: string, args: string[], options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv; shell?: boolean; signal?: AbortSignal }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd: options.cwd, env: options.env, shell: options.shell, signal: options.signal, timeout: 300_000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => (error ? reject(new Error(stderr.trim().split("\n").at(-1) || error.message)) : resolve(stdout)));
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.input ?? "");
  });
}

// Git for Windows understands this name too, but not the "\\\\.\\nul" of os.devNull.
const NOWHERE = "/dev/null";

/** git that cannot see this machine's credentials or configuration, and speaks https only. */
function git(args: string[], options: { cwd?: string; input?: string; home: string }) {
  return run("git", ["-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "credential.helper=",
    "-c", "core.symlinks=false", "-c", "core.longpaths=true", "-c", "core.hooksPath=" + NOWHERE, ...args], {
    cwd: options.cwd,
    input: options.input,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_GLOBAL: NOWHERE,
      // Git for Windows keeps its certificate settings in the system configuration.
      ...(process.platform !== "win32" && { GIT_CONFIG_NOSYSTEM: "1" }), HOME: options.home, USERPROFILE: options.home, GIT_ASKPASS: "" },
  });
}

/** Accepts repository links, including GitHub links to a folder (…/tree/<branch>/<folder>). */
export async function parseRepoUrl(config: Config, input: string): Promise<{ url: string; ref?: string; folder?: string; name: string }> {
  const text = input.trim();
  const full = /^[\w.-]+\/[\w.-]+$/.test(text) ? `https://github.com/${text}` : text;
  if (!URL.canParse(full)) throw new AppError(400, "invalid_repo_url");
  const url = new URL(full);
  if (url.protocol !== "https:" || url.username || url.password) throw new AppError(400, "invalid_repo_url");
  if (!config.allowPrivateProviderUrls) {
    const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) throw new AppError(400, "invalid_repo_url");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.hostname === "github.com" && parts.length >= 2) {
    const [owner, repo, kind, ref, ...rest] = parts;
    const name = repo!.replace(/\.git$/, "");
    return { url: `https://github.com/${owner}/${name}.git`, name,
      ...((kind === "tree" || kind === "blob") && ref && { ref, folder: rest.join("/").replace(/\/?SKILL\.md$/, "") }) };
  }
  return { url: url.href, name: parts.at(-1)?.replace(/\.git$/, "") ?? "repo" };
}

/** Clones only the folders that contain skills. */
async function clone(source: { url: string; ref?: string; folder?: string }, target: string, home: string, pattern?: string) {
  await git(["clone", "--quiet", "--depth", "1", "--filter=blob:none", "--no-checkout", ...(source.ref ? ["--branch", source.ref] : []), source.url, target], { home });
  const tree = (await git(["ls-tree", "-r", "--name-only", "HEAD"], { cwd: target, home })).split("\n").filter(Boolean);
  const scope = source.folder ? tree.filter((f) => f.startsWith(`${source.folder}/`)) : tree;
  const dirs = pickSkillDirs(scope, source.folder ? undefined : pattern);
  if (!dirs.length) throw new AppError(400, "no_skills_found");
  // A skill at the repository root needs the whole repository.
  if (!dirs.includes("")) await git(["sparse-checkout", "set", "--cone", "--stdin"], { cwd: target, home, input: dirs.join("\n") });
  await git(["checkout", "--quiet"], { cwd: target, home });
  const commit = (await git(["rev-parse", "--short", "HEAD"], { cwd: target, home })).trim();
  await rm(path.join(target, ".git"), { recursive: true, force: true });
  return { dirs, commit };
}

async function npmInstall(dir: string, pkg: string, home: string) {
  // Without its own package.json, npm would install into a parent project.
  await writeFile(path.join(dir, "package.json"), '{"private":true}\n');
  const windows = process.platform === "win32";
  await run(windows ? "npm.cmd" : "npm", ["install", "--no-audit", "--no-fund", "--no-package-lock", pkg], {
    cwd: dir, shell: windows, env: { ...process.env, npm_config_cache: path.join(home, "npm-cache") },
  });
}

const working = new Set<string>();

/** Builds a pack in a temporary folder, then moves it into place in one step. */
async function build(config: Config, userId: string, id: string, fill: (dir: string, home: string) => Promise<Omit<Pack, "id">>): Promise<Pack> {
  const key = `${userId}/${id}`;
  if (working.has(key)) throw new AppError(409, "skill_busy");
  working.add(key);
  const root = skillsDir(config, userId);
  const temp = path.join(root, `.install-${randomUUID()}`);
  try {
    const dir = path.join(temp, "pack");
    await mkdir(dir, { recursive: true });
    const pack: Pack = { id, ...(await fill(dir, temp)) };
    if (!pack.skills.length) throw new AppError(400, "no_skills_found");
    await writeFile(path.join(dir, META), JSON.stringify(pack));
    await rm(path.join(root, id), { recursive: true, force: true });
    // Windows virus scanners can hold new files for a moment.
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(dir, path.join(root, id));
        break;
      } catch (error) {
        if (attempt === 10) throw error;
        await new Promise((done) => setTimeout(done, attempt * 200));
      }
    }
    return pack;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, "skill_install_failed", (error as Error).message.slice(0, 300));
  } finally {
    working.delete(key);
    await rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

const fromCatalog = (e: CatalogEntry) => ({
  name: e.name, description: e.description, details: e.details, category: e.category, icon: e.icon, author: e.author,
  permissions: e.permissions, repo: e.repo, limits: e.limits, always: e.always,
});

export function installFromCatalog(config: Config, userId: string, entry: CatalogEntry): Promise<Pack> {
  return build(config, userId, entry.id, async (dir, home) => {
    if (entry.npm) {
      await npmInstall(dir, entry.npm, home);
      await mkdir(path.join(dir, "codegraph"));
      await writeFile(path.join(dir, "codegraph", "SKILL.md"), entry.overlay!);
      return { ...fromCatalog(entry), skills: await describeSkills(dir, ["codegraph"], entry.id) };
    }
    const repo = path.join(dir, "repo");
    const { dirs, commit } = await clone(await parseRepoUrl(config, entry.repo), repo, home, entry.path);
    if ((await walk(repo)).bytes > MAX_PACK_BYTES) throw new AppError(413, "skill_too_large");
    const skills = await describeSkills(repo, dirs, entry.id);
    return { ...fromCatalog(entry), commit, skills: skills.map((s) => ({ ...s, dir: path.posix.join("repo", s.dir) })) };
  });
}

/** Installs from any repository link. Catalog repositories keep their catalog settings. */
export async function installFromUrl(config: Config, userId: string, input: string): Promise<Pack> {
  const source = await parseRepoUrl(config, input);
  const known = !source.folder && CATALOG.find((c) => c.repo.toLowerCase() === source.url.toLowerCase());
  if (known) return installFromCatalog(config, userId, known);
  const leaf = source.folder?.split("/").at(-1);
  let id = slug(leaf && leaf !== "skills" ? leaf : source.name);
  if (CATALOG.some((c) => c.id === id)) id = `${id}-custom`;
  return build(config, userId, id, async (dir, home) => {
    const repo = path.join(dir, "repo");
    const { dirs, commit } = await clone(source, repo, home);
    if ((await walk(repo)).bytes > MAX_PACK_BYTES) throw new AppError(413, "skill_too_large");
    const skills = (await describeSkills(repo, dirs, id)).map((s) => ({ ...s, dir: path.posix.join("repo", s.dir) }));
    return { name: source.name, repo: source.url, commit, ...customFields(skills), skills };
  });
}

function customFields(skills: SkillMeta[]) {
  return {
    description: skills.length === 1 ? skills[0]!.description.slice(0, 200) || "Custom skill." : `${skills.length} skills added by you.`,
    details: skills.slice(0, 30).map((s) => s.folder).join(", "), category: "Custom", icon: "blocks", author: "you", permissions: [],
  };
}

/** A single SKILL.md, or a .zip holding one or more skill folders. */
export function installUpload(config: Config, userId: string, filename: string, data: Buffer): Promise<Pack> {
  const base = filename.replace(/\.(zip|md|skill)$/i, "");
  const zipped = /\.(zip|skill)$/i.test(filename);
  if (!zipped && !/\.md$/i.test(filename)) throw new AppError(400, "invalid_skill_file");
  let files: [string, Uint8Array][];
  if (zipped) {
    let total = 0;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(data, { filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UPLOAD_UNPACKED) throw new AppError(413, "skill_too_large");
        return !f.name.endsWith("/");
      } });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(400, "invalid_skill_file");
    }
    // Refuse anything that could be written outside the folder.
    files = Object.entries(entries).filter(([name]) => !/(^|\/)(\.\.|__MACOSX|\.asx\.json)(\/|$)|^\/|\\|:|\0/.test(name));
  } else files = [["SKILL.md", data]];

  const skillName = frontmatter(Buffer.from(files.find(([n]) => /(^|\/)SKILL\.md$/i.test(n))?.[1] ?? []).toString("utf8"), "name");
  const id = `custom-${slug(!zipped && skillName ? skillName : base)}`;
  return build(config, userId, id, async (dir) => {
    for (const [name, content] of files) {
      const target = path.join(dir, "repo", ...name.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    const repo = path.join(dir, "repo");
    if (!existsSync(repo)) throw new AppError(400, "no_skills_found");
    const skills = (await describeSkills(repo, pickSkillDirs(files.map(([n]) => n)), !zipped ? skillName || base : base))
      .map((s) => ({ ...s, dir: path.posix.join("repo", s.dir) }));
    return { name: base === "SKILL" && skillName ? skillName : base, ...customFields(skills), skills };
  });
}

export async function uninstall(config: Config, userId: string, packId: string): Promise<void> {
  const pack = (await installedPacks(config, userId)).find((p) => p.id === packId);
  if (!pack) throw notFound();
  await rm(path.join(skillsDir(config, userId), pack.id), { recursive: true, force: true, maxRetries: 3 });
}

/* ── using ── */

interface Entry { pack: Pack; id: string; skill: SkillMeta }

const entries = (packs: Pack[]): Entry[] => packs.flatMap((pack) => pack.skills.map((skill) => ({ pack, skill, id: `${pack.id}/${skill.folder}` })));

/** Accepts "pack/skill", a skill's name, or its folder name. */
function resolve(name: string, packs: Pack[]): Entry | undefined {
  const wanted = name.trim().replace(/^\//, "").toLowerCase();
  const all = entries(packs);
  return all.find((e) => e.id.toLowerCase() === wanted)
    ?? all.find((e) => e.skill.folder.toLowerCase() === wanted || e.skill.name.toLowerCase() === wanted);
}

export function findSkills(query: string, packs: Pack[], limit = 12): string {
  const words = [...new Set(query.toLowerCase().match(/[a-z0-9+#]{2,}/g) ?? [])];
  const found = entries(packs)
    .map((e) => {
      const name = `${e.id} ${e.skill.name}`.toLowerCase();
      const text = e.skill.description.toLowerCase();
      return { e, score: words.reduce((n, w) => n + (name.includes(w) ? 4 : 0) + (text.includes(w) ? 1 : 0), 0) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id))
    .slice(0, limit);
  return found.map(({ e }) => `${e.id} — ${e.skill.description.slice(0, 240)}`).join("\n")
    || "No installed skill matches. Try other keywords in English.";
}

async function render(config: Config, userId: string, entry: Entry, file: string): Promise<string> {
  const relative = [entry.pack.id, entry.skill.dir, file].filter(Boolean).join("/");
  const target = path.join(skillsDir(config, userId), ...relative.split("/"));
  if (!(await lstat(target)).isFile()) return "Not a file.";
  const body = (await readFile(target, "utf8")).replaceAll("{{skills}}", visibleDir(config, userId))
    // npm's launchers need their extension in PowerShell.
    .replaceAll("{{cmd}}", config.terminalMode === "host" && process.platform === "win32" ? ".cmd" : "");
  const text = body.length > MAX_SKILL ? `${body.slice(0, MAX_SKILL)}\n[truncated]` : body;
  if (file !== "SKILL.md") return text;
  const others = entry.skill.files.filter((f) => f !== "SKILL.md");
  return [
    `Skill ${entry.id}. It may have been written for a coding agent such as Claude Code; adapt it as follows.`,
    "Read = read_file, Write = write_file, Edit = edit_file, Bash/Glob/Grep = run_command, WebSearch = web_search, WebFetch = open_url, Skill = read_skill. Use only tools you were actually given; if one is missing (command and file tools need Agent mode), say what the user should switch on. There are no subagents or hooks.",
    entry.pack.limits,
    `For commands, this skill's folder is ${[visibleDir(config, userId), entry.pack.id, entry.skill.dir].filter(Boolean).join("/")} ; use that path for its scripts and data.`,
    others.length && `Other files, readable with read_skill(name, file): ${others.slice(0, 60).join(", ")}`,
    `\n${text}`,
  ].filter(Boolean).join("\n");
}

export async function readSkill(config: Config, userId: string, packs: Pack[], name: string, file?: string): Promise<{ output: string; failed: boolean }> {
  const entry = resolve(name, packs);
  if (!entry) return { output: `No installed skill is called "${name}". Use find_skills.`, failed: true };
  const wanted = file || "SKILL.md";
  // Only files listed at install time can be read, so a path cannot leave the skill's folder.
  if (!entry.skill.files.includes(wanted)) return { output: `"${wanted}" is not a file of ${entry.id}.`, failed: true };
  return { output: await render(config, userId, entry, wanted), failed: false };
}

/**
 * Skills that go straight into the instructions: the ones marked "always", and any the
 * user names, so that they also work with models that cannot call tools. A skill counts
 * as named by "/name", "skill name" or simply its name in the message ("pake humanizer").
 */
export async function directSkills(config: Config, userId: string, message: string, packs: Pack[]): Promise<{ id: string; text: string }[]> {
  const chosen = new Map<string, Entry>();
  for (const pack of packs) {
    const entry = pack.always ? resolve(`${pack.id}/${pack.always}`, [pack]) : undefined;
    if (entry) chosen.set(entry.id, entry);
  }
  const found = entries(packs)
    .map((e) => {
      const names = new Set([e.skill.folder, e.skill.name, e.id, ...(e.pack.skills.length === 1 ? [e.pack.id, e.pack.name] : [])]
        .map((n) => n.toLowerCase()).filter(Boolean));
      const at = Math.min(...[...names].map((n) => mentionAt(message, n)).filter((i) => i >= 0));
      return { e, at };
    })
    .filter(({ at }) => Number.isFinite(at))
    .sort((a, b) => a.at - b.at);
  for (const { e } of found.slice(0, 3)) chosen.set(e.id, e);
  return Promise.all([...chosen.values()].map(async (e) => ({ id: e.id, text: await render(config, userId, e, "SKILL.md") })));
}

/** Where the message names a skill, or -1. Short names ("qa") only count after a slash. */
function mentionAt(message: string, name: string): number {
  if (name.length < 2) return -1;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = name.length < 3 ? `(?:^|\\s)\\/${escaped}(?![\\w-])` : `(?<![\\w-])${escaped}(?![\\w-])`;
  return new RegExp(pattern, "i").exec(message)?.index ?? -1;
}

export function skillIndex(packs: Pack[]): string {
  const lines = packs.map((pack) => {
    const names = pack.skills.length <= 20 ? `: ${pack.skills.map((s) => s.folder).join(", ")}` : "";
    return `- ${pack.id} (${pack.skills.length} skill${pack.skills.length === 1 ? "" : "s"}) ${pack.description.slice(0, 200)}${names}`;
  });
  return lines.length
    ? `Installed skills (expert instructions you can load):\n${lines.join("\n")}\nWhen a task matches one, load it with read_skill before answering (use find_skills to search the large packs) and follow it. Do not load skills for small talk or simple questions.`
    : "No skills are installed.";
}
