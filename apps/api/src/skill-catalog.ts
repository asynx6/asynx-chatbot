/** The skill packs offered for installation. Installing one clones its repository. */
export interface CatalogEntry {
  id: string;
  name: string;
  repo: string;
  category: string;
  icon: string;
  author: string;
  description: string;
  details: string;
  permissions: string[];
  /** Folders that each hold one skill, e.g. "skills/*". All SKILL.md folders when omitted. */
  path?: string;
  /** Told to the model: what the skill expects that is not available here. */
  limits?: string;
  /** A skill of this pack that is applied to every request while installed. */
  always?: string;
  /** An npm package installed into the pack, and instructions written for this app. */
  npm?: string;
  overlay?: string;
}

const github = (slug: string) => `https://github.com/${slug}.git`;

const CODEGRAPH = `---
name: codegraph
description: Index the workspace code and query it - find symbols, callers, callees, impact of a change, and the source relevant to a task. Use when asked how code works, where something is used, or what a change would break.
---

# CodeGraph

CodeGraph is a CLI that builds a local index of code. It is installed at \`{{skills}}/codegraph/node_modules/.bin/codegraph{{cmd}}\`;
run it with \`run_command\` using that full path (in PowerShell: \`& "<path>"\`). Below, \`codegraph\` stands for that path.

1. Index once (writes \`.codegraph/\`): \`codegraph init .\`. At the workspace root use \`codegraph init . --force\`.
2. After files change: \`codegraph sync .\`
3. Query:
   - \`codegraph query <name>\` find symbols
   - \`codegraph explore "<question or names>"\` relevant source and call paths in one shot
   - \`codegraph node <symbol or file>\` one symbol with its callers and callees
   - \`codegraph callers <symbol>\` / \`codegraph callees <symbol>\`
   - \`codegraph impact <symbol>\` what a change would affect

Report only what the commands print.
`;

export const CATALOG: CatalogEntry[] = [
  { id: "humanizer", name: "Humanizer", repo: github("blader/humanizer"), path: "skills/*", category: "Writing", icon: "sparkles", author: "blader",
    description: "Rewrite AI-sounding text so it reads like a person wrote it.", details: "Removes common AI writing tells without changing the meaning.", permissions: ["Read files"] },
  { id: "rust-anything", name: "Rust Anything", repo: github("erkamyaman/rust-anything"), path: "skills/*", category: "Development", icon: "code", author: "erkamyaman",
    description: "Port code from other languages to Rust, unit by unit.", details: "Migration method and per-language notes. Its CLI and a Rust toolchain are not installed by this.", permissions: ["Read files", "Write files"],
    limits: "Do not assume the rust-anything CLI, its MCP tools or cargo are installed; check first, and never claim a gate, build or benchmark passed without running it." },
  { id: "superpowers", name: "Superpowers", repo: github("obra/superpowers"), path: "skills/*", category: "Development", icon: "blocks", author: "obra",
    description: "Brainstorming, planning, TDD and systematic debugging workflows.", details: "Engineering process skills. Steps that dispatch subagents are done one after another.", permissions: ["Read files", "Write files", "Run commands"],
    limits: "Subagents are not available. Do subagent tasks yourself, one after another." },
  { id: "codegraph", name: "CodeGraph", repo: github("colbymchenry/codegraph"), category: "Development", icon: "git", author: "colbymchenry",
    description: "Index a codebase and query symbols, callers and impact.", details: "Installs the codegraph CLI from npm (about 300 MB) with instructions written for this app.", permissions: ["Read files", "Run commands"],
    npm: "@colbymchenry/codegraph@1.6.7", overlay: CODEGRAPH },
  { id: "understand-anything", name: "Understand Anything", repo: github("KnowifyLab/Understand-Anything"), path: "understand-anything-plugin/skills/*", category: "Development", icon: "notebook", author: "KnowifyLab",
    description: "Explain codebases, map domains and write onboarding guides.", details: "The analysis workflows. The plugin's graph scripts and web dashboard are not included.", permissions: ["Read files", "Run commands"],
    limits: "The plugin's scripts, subagents and dashboard are NOT available. Do the analysis yourself with the file tools." },
  { id: "cybersecurity", name: "Cybersecurity Skills", repo: github("mukul975/Anthropic-Cybersecurity-Skills"), path: "skills/*", category: "Security", icon: "shield", author: "mukul975",
    description: "Hundreds of security playbooks.", details: "Forensics, threat hunting, detection, cloud and application security procedures.", permissions: ["Read files", "Run commands"],
    limits: "Never claim a tool was run unless you ran it. Only help with authorized work." },
  { id: "karpathy", name: "Karpathy Guidelines", repo: github("multica-ai/andrej-karpathy-skills"), path: "skills/*", category: "Development", icon: "code", author: "multica-ai",
    description: "Habits that keep coding answers simple and surgical.", details: "Always applied while installed: think first, keep it simple, change only what is needed, verify.", permissions: [],
    always: "karpathy-guidelines" },
  { id: "ecc", name: "ECC", repo: github("affaan-m/ECC"), path: "skills/*", category: "Development", icon: "database", author: "affaan-m",
    description: "Coding standards, patterns, testing and research playbooks.", details: "The skills from ECC. Its Claude Code hooks, commands and subagents are not included.", permissions: ["Read files", "Write files", "Run commands"],
    limits: "Claude Code hooks, slash commands and subagents are not available." },
  { id: "ui-ux-pro-max", name: "UI/UX Pro Max", repo: github("nextlevelbuilder/ui-ux-pro-max-skill"), path: ".claude/skills/*", category: "Design", icon: "sparkles", author: "nextlevelbuilder",
    description: "Design systems, palettes, typography and UX rules.", details: "Includes searchable design data and a Python search script (needs Python 3).", permissions: ["Read files", "Run commands"] },
  { id: "stitch", name: "Stitch Skills", repo: github("google-labs-code/stitch-skills"), path: "plugins/*/skills/*", category: "Design", icon: "file", author: "google-labs-code",
    description: "Design prompts, DESIGN.md files and React component conversion.", details: "Skills that generate screens need Google's Stitch MCP server, which you can add in Settings > MCP servers.", permissions: ["Read files", "Write files"],
    limits: "Screens can only be generated if a Stitch MCP server is connected (its tools are then listed)." },
];
