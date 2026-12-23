# Architecture

```text
Browser (React, apps/web)
   │  REST + server-sent events, cookie session
   ▼
API (Fastify) ───────────► PostgreSQL (or embedded PGlite in development)
   │            └────────► Model provider and search (HTTPS, SSRF-guarded)
   │  Unix socket: workspace id + command
   ▼
Runner ──► unshare + sandbox-init.sh ──► command inside /workspace
```

| Path | Contents |
| --- | --- |
| `apps/web` | The redesigned client. `src/lib` is its data layer; pages and components are the design. |
| `apps/api` | Sessions, saved state, files, model runs with tools, terminal, research. |
| `apps/runner` | Sandbox runtime. No database access and no secrets. |
| `packages/shared` | Types shared by the API and the runner. |
| `tests` | Vitest suites and the browser smoke test. |

## Data

The client owns its data model. The server stores three encrypted documents per account (`settings`, `chats`, `workspace`) and the files on disk. Tables from earlier versions are left in place and unused.

## A run

`POST /api/runs` receives the conversation, provider, system prompt, capabilities and permissions, and streams steps, text, sources and approval requests. It runs at most 20 model calls. Closing the connection stops it.

## Decisions

- **Linux namespaces, not containers per command.** Fast and testable, but shares the host kernel and has no seccomp filter.
- **Separate runner process.** The API never executes shell commands; the runner accepts a validated UUID and a command over a `0600` Unix socket.
- **PGlite for development**, the same SQL as production. CI also runs the API tests against PostgreSQL.
- **Server-sent events** for runs; stop and approval are ordinary requests.
- **No job queue.** Run one API instance.
