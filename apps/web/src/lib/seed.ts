import type { Agent, Conversation, Project, Skill, WorkFile } from "./types";

const H = 3600_000;
const D = 24 * H;
const now = () => Date.now();

export function seedConversations(): Conversation[] {
  const t = now();
  return [
    {
      id: "c-welcome",
      title: "Welcome to AsynxChat",
      createdAt: t - 12 * 60_000,
      updatedAt: t - 10 * 60_000,
      messages: [
        { id: "m1", role: "user", content: "What can I do in this workspace?", createdAt: t - 12 * 60_000 },
        {
          id: "m2",
          role: "assistant",
          createdAt: t - 11 * 60_000,
          status: "done",
          model: "Demo · Fast",
          content: `AsynxChat is a workspace for working with models, files, and agents in one place.

## What you can do

- **Chat** with any OpenAI-compatible model, or use the built-in demo engine
- **Organize** conversations into projects with shared instructions
- **Run agents** and watch every tool call in the activity log
- **Explore files** and use the sandboxed terminal

## Quick start

| Area | Where | Notes |
| --- | --- | --- |
| Providers | Settings > Models | Add an API key to go beyond demo mode |
| Agents | Agents | Configure tools, then run a task |
| Files | Files | Upload text or images |

> Tip: press \`Ctrl\` + \`K\` to search, and \`Shift\` + \`Enter\` for a new line in the composer.

\`\`\`ts
// Messages are rendered as Markdown with syntax highlighting
const greet = (name: string) => \`Hello, \${name}\`;
console.log(greet("AsynxChat"));
\`\`\``,
        },
      ],
    },
    {
      id: "c-debounce",
      title: "Debounce hook in React",
      createdAt: t - 1 * D - 2 * H,
      updatedAt: t - 1 * D - 2 * H,
      messages: [
        { id: "m3", role: "user", content: "Write a typed useDebouncedValue hook", createdAt: t - 1 * D - 2 * H },
        {
          id: "m4",
          role: "assistant",
          createdAt: t - 1 * D - 2 * H + 20_000,
          status: "done",
          model: "Demo · Fast",
          content: `Here is a small, dependency-free hook:

\`\`\`tsx
import { useEffect, useState } from "react";

export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);

  return debounced;
}
\`\`\`

The cleanup function cancels the pending timer whenever \`value\` or \`delay\` changes, so only the last value within the window is committed.`,
        },
      ],
    },
    {
      id: "c-vector",
      title: "Vector database comparison",
      createdAt: t - 4 * D,
      updatedAt: t - 4 * D,
      pinned: true,
      messages: [
        { id: "m5", role: "user", content: "Compare pgvector and Qdrant for a 5M document corpus", createdAt: t - 4 * D },
        {
          id: "m6",
          role: "assistant",
          createdAt: t - 4 * D + 30_000,
          status: "done",
          model: "Demo · Reasoning",
          content: `At 5M documents both work well. The deciding factor is usually operations, not raw speed.

| | pgvector | Qdrant |
| --- | --- | --- |
| Setup | Extension on existing Postgres | Separate service |
| Filtering | Full SQL | Payload filters |
| Scaling | Vertical, read replicas | Sharding built in |
| Best for | Transactional + vector data | Dedicated, high-QPS search |

**Recommendation:** start with pgvector if you already run Postgres. Move to Qdrant when index build times or recall tuning become a bottleneck.`,
        },
      ],
    },
  ];
}

export function seedProjects(): Project[] {
  const t = now();
  return [
    { id: "p-docs", name: "Product documentation", description: "Drafting and reviewing public docs and changelogs.", instructions: "Write in a clear, neutral tone. Prefer short paragraphs and concrete examples.", color: 0, updatedAt: t - 2 * H, starred: true, fileIds: ["f-readme", "f-notes"] },
    { id: "p-api", name: "API redesign", description: "Planning the v2 REST API and migration guide.", instructions: "Follow semantic versioning. Always call out breaking changes explicitly.", color: 1, updatedAt: t - 1 * D, fileIds: ["f-config", "f-pkg"] },
    { id: "p-research", name: "Market research", description: "Competitor analysis and customer interview synthesis.", instructions: "Cite sources. Separate facts from interpretation.", color: 2, updatedAt: t - 6 * D, fileIds: ["f-data"] },
  ];
}

export function seedSkills(): Skill[] {
  const s = (id: string, name: string, category: string, icon: string, description: string, details: string, permissions: string[], installed = false, version = "1.0.0", author = "Asynx"): Skill => ({ id, name, category, icon, description, details, permissions, installed, version, author });
  return [
    s("web-search", "Web search", "Research", "globe", "Search the web and return cited sources.", "Issues search queries, reads top results, and returns concise findings with citations. Used by Research and the composer web toggle.", ["Network access"], true, "1.4.0"),
    s("doc-summarizer", "Document summarizer", "Productivity", "file", "Condense long documents into structured briefs.", "Chunks long inputs, extracts key claims, and produces an outline with action items.", ["Read files"], true, "1.1.2"),
    s("code-interpreter", "Code interpreter", "Development", "code", "Write, run, and debug short programs in a sandbox.", "Executes code in an isolated sandbox and returns stdout, stderr, and generated artifacts.", ["Run code", "Write files"], true, "2.0.1"),
    s("git-assistant", "Git assistant", "Development", "git", "Explain diffs, draft commit messages and PR descriptions.", "Reads a diff or log and produces conventional commit messages, review notes, and release summaries.", ["Read files"], false, "0.9.4"),
    s("sql-builder", "SQL query builder", "Data", "database", "Turn questions into safe, explainable SQL.", "Generates parameterized queries from a schema, with an explanation and a dry-run EXPLAIN plan.", ["Read files"], false, "1.2.0"),
    s("data-viz", "Data visualization", "Data", "chart", "Produce charts from CSV or JSON.", "Infers column types, suggests chart types, and exports SVG or PNG charts.", ["Read files", "Write files"], false, "0.8.0"),
    s("shell-automation", "Shell automation", "Development", "terminal", "Compose and explain shell pipelines.", "Drafts shell scripts with safety checks, and explains each stage of an existing pipeline.", ["Run commands"], false, "1.0.3"),
    s("security-review", "Security review", "Security", "shield", "Scan code and configs for common vulnerabilities.", "Checks for injection risks, secrets in source, and insecure defaults, with remediation guidance.", ["Read files"], false, "0.7.1"),
    s("api-tester", "API tester", "Development", "webhook", "Compose requests and validate responses.", "Builds request collections from OpenAPI specs and asserts on status codes and schemas.", ["Network access"], false, "1.0.0"),
    s("translator", "Translator", "Productivity", "languages", "Translate while preserving tone and formatting.", "Context-aware translation that keeps Markdown, code, and placeholders intact.", [], true, "1.3.0"),
    s("image-vision", "Image analysis", "Research", "image", "Describe and extract text from images.", "Reads screenshots, diagrams, and photos, and extracts structured information.", ["Read files"], false, "0.6.0"),
    s("meeting-notes", "Meeting notes", "Productivity", "notebook", "Turn transcripts into decisions and action items.", "Segments transcripts by topic, extracts decisions, owners, and deadlines.", ["Read files"], false, "1.0.0"),
  ];
}

export function seedAgents(): Agent[] {
  return [
    { id: "a-research", name: "Research analyst", description: "Gathers sources, reads them, and writes a cited brief.", model: "demo::reasoning", instructions: "Search broadly, cross-check claims, and return a brief with citations.", tools: ["search", "files"], status: "idle", icon: "search" },
    { id: "a-code", name: "Code reviewer", description: "Reads the workspace and reports bugs and risky patterns.", model: "demo::fast", instructions: "Review changes for correctness, security, and readability. Be specific.", tools: ["files", "terminal", "code"], status: "idle", icon: "code" },
    { id: "a-docs", name: "Docs writer", description: "Keeps README and guides in sync with the project.", model: "demo::fast", instructions: "Update documentation to match current behavior. Keep it concise.", tools: ["files"], status: "idle", icon: "file" },
  ];
}

export function seedFiles(): WorkFile[] {
  const t = now();
  const f = (id: string, name: string, type: string, modified: number, content: string): WorkFile => ({ id, name, type, modified, content, size: new Blob([content]).size });
  return [
    f("f-readme", "README.md", "text/markdown", t - 2 * H, "# Acme API\n\nA small REST service for managing orders.\n\n## Getting started\n\n```bash\nnpm install\nnpm run dev\n```\n\n## Endpoints\n\n- `GET /orders`\n- `POST /orders`\n- `GET /orders/:id`\n"),
    f("f-notes", "notes.txt", "text/plain", t - 5 * H, "Release notes draft\n- Faster search indexing\n- New export formats\n- Fixed timezone bug in reports\n"),
    f("f-pkg", "package.json", "application/json", t - 1 * D, '{\n  "name": "acme-api",\n  "version": "2.0.0",\n  "scripts": {\n    "dev": "node server.js",\n    "test": "vitest"\n  }\n}\n'),
    f("f-config", "config.json", "application/json", t - 2 * D, '{\n  "port": 8080,\n  "logLevel": "info",\n  "features": { "exports": true, "beta": false }\n}\n'),
    f("f-data", "interviews.csv", "text/csv", t - 6 * D, "id,segment,score,quote\n1,SMB,8,\"Setup was fast\"\n2,Enterprise,6,\"Needs SSO\"\n3,SMB,9,\"Love the search\"\n4,Enterprise,7,\"Audit logs please\"\n"),
    f("f-server", "server.js", "text/javascript", t - 3 * D, "import http from 'node:http';\n\nconst server = http.createServer((req, res) => {\n  res.setHeader('content-type', 'application/json');\n  res.end(JSON.stringify({ ok: true }));\n});\n\nserver.listen(8080);\n"),
  ];
}
