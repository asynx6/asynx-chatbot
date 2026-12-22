# Architecture

```text
Browser (React)
   │  REST + server-sent events, cookie session
   ▼
API (Fastify) ───────────► PostgreSQL (or embedded PGlite in development)
   │            └────────► Model provider (HTTPS, SSRF-guarded)
   │  Unix socket: workspace id + command
   ▼
Runner ──► unshare + sandbox-init.sh ──► command inside /workspace
```

## Layout

| Path | Contents |
| --- | --- |
| `apps/web` | Vite, React, TypeScript client. Translations in `src/i18n`. |
| `apps/api` | REST API, agent loop, provider adapters, workspace access, migrations. |
| `apps/runner` | Sandbox runtime. No database access and no secrets. |
| `packages/shared` | Types and Zod schemas used across boundaries. |
| `tests` | Vitest suites and the browser smoke test. |

## Agent loop

1. The API stores the user message and an assistant message with status `streaming`.
2. The provider response is forwarded to the browser as events.
3. For each tool call, the permission policy decides whether to wait for approval. Before the first change in a run, a checkpoint is taken.
4. Tool results go back to the model. A run is limited to 20 model calls.
5. The message ends as `complete`, `interrupted` (stopped or disconnected), or `error`.

Only one run or command is active per conversation, so two writers never share a workspace.

## Decisions

### ADR-1: Linux namespaces instead of per-conversation containers
Starting a container per command needs access to a container engine, and handing the API the Docker socket is equivalent to host root. The runner instead creates namespaces directly with `util-linux`. This is fast and testable, but it shares the host kernel and has no seccomp filter. A microVM or gVisor backend can replace `runSandboxed` without changing the API.

### ADR-2: A separate runner process
The API never executes shell commands. The runner accepts only a validated workspace UUID and a command over a `0600` Unix socket. In Compose it runs in its own container with no network.

### ADR-3: Embedded PostgreSQL for development
PGlite lets the project run and be tested without a database server while using the same SQL as production. CI runs the API suite against real PostgreSQL as well.

### ADR-4: One package, no workspace tooling
The applications share one `package.json`. Separate packages would add build configuration without a current benefit. Revisit when components are versioned or deployed independently.

### ADR-5: Server-sent events over WebSocket
Traffic during a run is one-directional. Stop and approval are ordinary authenticated POST requests, which keeps authorization in one place.

### ADR-6: No Redis or job queue yet
Runs live in the API process. Run only one API instance. A queue and worker are required before horizontal scaling.

### ADR-7: Python bridge for pseudo-terminals
A native PTY module would add a compile step to the runner. A short Python program inside the sandbox owns the pseudo-terminal instead, using a private `devpts` instance. Output streams over SSE and input arrives as ordinary requests, so authentication and CSRF rules stay the same.

### ADR-8: Untrusted documents are parsed inside the sandbox
Document parsers are a common source of vulnerabilities. They are bundled into one file, mounted read-only at `/opt/tools`, and run in the same kind of sandbox as agent commands.
