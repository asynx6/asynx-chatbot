# Specification audit

A section-by-section comparison of the code with the build specification. **Done** means implemented and exercised by a test. **Partial** lists what exists and what is missing. **Missing** means there is nothing yet.

| § | Area | State | Exists | Missing |
| --- | --- | --- | --- | --- |
| 1 | Identity and design | Partial | Name, tagline, charcoal dark theme, light theme, design tokens | Changeable accent; typography, elevation and breakpoint tokens |
| 2 | Stack and architecture | Partial | Vite, React, strict TypeScript, Router, TanStack Query, Fastify, PostgreSQL, migrations, SSE, separate runner, xterm.js | Zustand, Tailwind or CSS Modules, Radix, Motion, React Hook Form, editor component, list virtualization, object storage, job queue and worker, Redis, monorepo packages, metrics, reverse proxy configuration |
| 3.1–3.2 | Sandbox isolation | Partial | Per-conversation namespaces, no capabilities, read-only root, time, output and process limits | Seccomp, AppArmor, cgroup limits, disk quota, microVM or gVisor |
| 3.3 | Network isolation | Partial | No network in the sandbox; SSRF protection | Per-workspace domain allowlist, connection audit |
| 3.4 | Credentials | Partial | Encrypted keys, never returned | Key rotation, log redaction of secrets in tool output |
| 3.5 | Approvals | Partial | Ask every time, trusted, read-only | Plan-then-approve, allow selected tools, "always allow", editing a command before approval, impact summary |
| 3.6–3.9 | Injection, uploads, web and tenant security | Partial | Untrusted-data prompt, CSP, CSRF, rate limits, ownership checks, content sniffing for images | Prompt-injection test corpus, malware scan adapter, row-level security, account lockout, session rotation |
| 4.1–4.2 | Layout and motion | Partial | Sidebar, chat, workspace panel, mobile drawer, reduced motion | Resizable panels, keyboard shortcuts, bottom navigation, most transitions, toasts, skeletons |
| 4.3 | Chat | Partial | Streaming, stop, regenerate, edit and resend, copy, export, search, pin, rename, delete, tokens and latency, branching, in-chat search, pinned messages, archive, feedback, attachments, paste and drag-drop | Continue from message, voice |
| 4.4 | Markdown | Partial | GFM, highlighting, code copy, safe links, source cards | LaTeX, Mermaid |
| 4.5 | Composer | Partial | Enter and Shift+Enter, stop, model and mode selectors, auto-resize (where the browser supports `field-sizing`), draft autosave, attachments | Slash commands, `@` mentions, presets, context meter |
| 5 | Providers | Partial | OpenAI-compatible, Anthropic, and Gemini adapters; test; streaming toggle; abort; sampling parameters, reasoning effort (OpenAI-compatible), timeout, retry, encrypted custom headers, vision and tool switches, favorites, recent models, model notes with context window and price, fallback chain, cost estimates, cached and reasoning tokens, time to first token | JSON mode, provider status indicator, default model per project, per-task routing, separate fast and reasoning models, capability badges in the selector, grouping across providers. No adapter has been run against a live provider |
| 6.1–6.2 | Agent modes and lifecycle | Partial | Chat and agent modes, step limit, step states | Research, plan, code, review, debug, data and custom modes; persisted task state machine |
| 6.3–6.4 | Tools and timeline | Partial | Tool registry with schemas and risk, activity list | Typed per-tool execution records |
| 6.5, 17 | Subagents and task board | Missing | | Orchestration and UI |
| 7 | Terminal | Partial | Interactive PTY, ANSI colors, resize, history (shell), copy, log download, idle timeout | Multiple tabs in the UI, session persistence, background task list |
| 8 | Files | Partial | List, create, edit, upload, download, delete, image preview, PDF, DOCX, XLSX, PPTX and ZIP text preview | Tree, search, rename, move, folders, drag-drop, code editor, archive extraction, OCR, audio and video |
| 9 | Web research | Partial | Tavily search (not verified live), page reader, numbered sources, source cards, copy citations | Search filters and history, source panel, report export, other search providers |
| 10 | Skills | Partial | Create, import, export, edit, enable, uninstall, checksum, declared permissions, sandboxed test run, agent use | Registry and marketplace, project skills, version pinning and updates, signatures, dependencies |
| 11 | MCP hub | Missing | | Everything |
| 12 | Projects, Git, checkpoints | Partial | Checkpoints with diff and restore, projects with instructions and opt-in shared files | Git integration, per-file restore, retention |
| 13 | Memory and context | Partial | History, search, user, project, and conversation instructions | Memory, context summary and compaction |
| 14 | Settings and Prompt Studio | Partial | Theme, language, instructions, sessions, account deletion | Most sections, Prompt Studio |
| 15 | Multimodal | Partial | Image attachments sent to OpenAI-compatible and Anthropic models (needs a vision model) | Audio, video, OCR |
| 16 | Artifacts | Missing | Workspace files can be downloaded | Artifact library, versions, sandboxed HTML preview |
| 18 | Dashboard and analytics | Partial | Usage table | Dashboard, cost, health, storage |
| 19 | Global search and command palette | Missing | Conversation search only | Both |
| 20 | Accessibility and responsiveness | Partial | Labels, focus styles, reduced motion, overflow checks at 360, 390, 768 and 1920 px | Screen reader audit, dialog focus management, landscape testing |
| 21 | Errors and resilience | Partial | Typed error codes, partial output stored as interrupted | Retry with backoff, event replay |
| 22 | Data model | Partial | Users, sessions, providers, projects, conversations, messages, usage, checkpoints, audit logs, skills | The remaining entities |
| 23 | API contracts | Partial | Documented REST and events | Event IDs, sequence numbers, reconnect |
| 24 | Testing | Partial | Unit, integration, security, sandbox and browser tests; dependency audit | Secret scan; several listed cases belong to missing features |
| 25 | Observability | Partial | Structured logs, request IDs, health | Metrics, traces, audit viewer, full runbook |
| 26 | Pages | Partial | Authentication, chat, providers, skills, usage, settings, workspace panel | The other listed pages |
| 31 | Deliverables | Partial | Documentation, Compose, Dockerfile, migrations, tests, screenshots | |

## Order of remaining work

1. Plan mode, "always allow" rules, agent modes, and a persisted task state machine.
2. File tree with a code editor, then Git integration.
3. MCP hub, memory manager, and Prompt Studio.
4. Subagents, task board, artifacts, multimodal input, and command palette.
5. Sandbox hardening (seccomp, cgroups, quotas), metrics, and accessibility audit.
