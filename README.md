# AsynxChat

**Your AI workspace. Your tools. Your control.**

AsynxChat is a self-hosted AI workspace: chat, projects, skills, agents, activity, terminal, files, web research and settings. Connect any OpenAI-compatible provider; agents work on your files inside an isolated sandbox.

The web interface in `apps/web` is the design from the `asynxchat-ui-ux-redesign` branch. Its pages and components are used directly; the data layer in `src/lib` talks to this server.

![Agent mode](docs/screenshots/agent.png)

## How it works

- **No sign-in screen.** Each browser gets its own private account on first visit. Clearing the browser's storage loses access to that account.
- **Saved on the server:** settings (including API keys, encrypted at rest), conversations, projects, agents, run history and files.
- **Providers:** any OpenAI-compatible `/chat/completions` endpoint. Nothing is preinstalled: a new account has no model, chats, files, projects or agents.
- **Agent mode and agents:** list, read and write files, run sandboxed commands, read web pages. Your Tools and Permissions settings decide what is offered and what asks first.
- **Terminal:** a real shell command per line in the sandbox, on the same files as the Files page. No network; the working directory does not persist between lines.
- **Web search and Research:** real results need `TAVILY_API_KEY`. Without it, web search and the Research page are switched off.
- **Skills:** installing one adds its instructions to the system prompt; skills do not install code.
- **Limits:** 5 MB per file, 100 MB per workspace. Running replies and agent runs stop when the page is closed. With two tabs open, the last change wins.

## Requirements

- Linux with unprivileged user namespaces enabled (the sandbox does not run on macOS or Windows natively)
- Node.js 22.22 or later
- Python 3 (available to sandboxed commands)
- `util-linux` 2.36 or later (`unshare`, `setpriv`, `prlimit`, `pivot_root`)

On Ubuntu 23.10 and later, AppArmor restricts user namespaces by default:

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

This lowers a host-wide protection. Read [SECURITY.md](SECURITY.md) first.

## Quick start

```bash
git clone https://github.com/asynx6/asynx-chatbot.git
cd asynx-chatbot
npm ci
npm run dev
```

Open <http://localhost:5173> and add a provider under **Settings → Models**.

Development needs no configuration: it uses an embedded PostgreSQL database and generates an encryption key in `data/`.

## Production

```bash
cp .env.example .env    # set MASTER_KEY and POSTGRES_PASSWORD
docker compose up --build -d
```

The application listens on `127.0.0.1:3000`. Put a TLS reverse proxy in front of it. See the [deployment guide](docs/DEPLOYMENT.md).

## Adding a provider

In **Settings → Models**, open a preset (OpenAI, OpenRouter, Ollama or Custom endpoint), enter the key and model IDs, use **Test connection**, switch it on and pick it as the default model. Local servers such as Ollama need `ALLOW_PRIVATE_PROVIDER_URLS=true`. Agent mode needs a model that supports tool calling.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Runner, API, and web client with reload |
| `npm run build` / `npm start` | Production build and single-host start |
| `npm test` | Unit, integration, and sandbox isolation tests |
| `npm run test:e2e` | Browser smoke test (run `npm run build` and `npx playwright install chromium` first) |
| `npm run check` | Type check, lint, tests, and build |

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Security and threat model](SECURITY.md)
- [API reference](docs/API.md)
- [Deployment, backup, and troubleshooting](docs/DEPLOYMENT.md)
- [Implementation status](IMPLEMENTATION_STATUS.md)
- [Roadmap](ROADMAP.md)
