/** The skills that can be installed. An installed skill's instructions are sent to the model. */
import type { Skill } from "./types";

type Entry = Omit<Skill, "installed" | "version" | "author"> & { instructions: string };

const CATALOG: Entry[] = [
  { id: "doc-summarizer", name: "Document summarizer", category: "Productivity", icon: "file", description: "Condense long documents into structured briefs.", details: "Summarizes attached or workspace text files as an outline with key claims and action items.", permissions: ["Read files"],
    instructions: "When asked to summarize, give an outline of the key claims, then action items and open questions. Do not add facts that are not in the text." },
  { id: "code-interpreter", name: "Code interpreter", category: "Development", icon: "code", description: "Write, run, and debug short programs in the sandbox.", details: "In Agent mode, runs programs in an isolated sandbox without network access and reports their output.", permissions: ["Run code", "Write files"],
    instructions: "For calculations and data questions, write a short program and run it when a command tool is available, then report its real output. Never invent output." },
  { id: "git-assistant", name: "Git assistant", category: "Development", icon: "git", description: "Explain diffs, draft commit messages and PR descriptions.", details: "Reads a diff or log and writes conventional commit messages, review notes and release summaries.", permissions: ["Read files"],
    instructions: "For diffs and logs, write Conventional Commits messages, concise review notes and release summaries." },
  { id: "sql-builder", name: "SQL query builder", category: "Data", icon: "database", description: "Turn questions into safe, explainable SQL.", details: "Writes parameterized queries from a schema and explains them.", permissions: ["Read files"],
    instructions: "When writing SQL, use parameterized queries, state assumptions about the schema, explain the query, and warn before anything that changes data." },
  { id: "shell-automation", name: "Shell automation", category: "Development", icon: "terminal", description: "Compose and explain shell pipelines.", details: "Drafts shell scripts with safety checks and explains each stage of a pipeline.", permissions: ["Run commands"],
    instructions: "For shell scripts, use `set -euo pipefail` where supported, quote variables, explain each stage, and warn about destructive commands." },
  { id: "security-review", name: "Security review", category: "Security", icon: "shield", description: "Review code and configs for common vulnerabilities.", details: "Looks for injection risks, secrets in source and insecure defaults, with remediation guidance.", permissions: ["Read files"],
    instructions: "When reviewing code, check for injection, broken access control, exposed secrets and insecure defaults. Report each finding with severity, location and a fix, and say what was not checked." },
  { id: "translator", name: "Translator", category: "Productivity", icon: "languages", description: "Translate while preserving tone and formatting.", details: "Keeps Markdown, code and placeholders intact.", permissions: [],
    instructions: "When translating, preserve tone, Markdown, code blocks and placeholders exactly." },
  { id: "meeting-notes", name: "Meeting notes", category: "Productivity", icon: "notebook", description: "Turn transcripts into decisions and action items.", details: "Groups a transcript by topic and extracts decisions, owners and deadlines.", permissions: ["Read files"],
    instructions: "For meeting transcripts, list decisions, action items with owners and deadlines, and unresolved questions. Mark missing owners or dates as unknown." },
];

/** The catalog, keeping which skills were already installed. */
export function catalog(saved: Skill[] = []): Skill[] {
  const installed = new Set(saved.filter((s) => s.installed).map((s) => s.id));
  return CATALOG.map(({ instructions: _, ...s }) => ({ ...s, version: "1.0.0", author: "Asynx", installed: installed.has(s.id) }));
}

export const skillInstructions = (names: string[]) => CATALOG.filter((s) => names.includes(s.name)).map((s) => `Skill "${s.name}": ${s.instructions}`);
