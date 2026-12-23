# AsynxChat

**Your AI workspace. Your tools. Your control.**

AsynxChat is a self-hosted AI workspace. Connect your own model provider, chat with streaming responses, and let an agent work on files and run commands inside an isolated sandbox that belongs to a single conversation.

> **Project status:** early release (0.1.0). The core chat and agent workflows work end to end. Several features of the full product vision are not built yet; see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

![Agent running a command in the sandbox](docs/screenshots/agent.png)

## Features

- **Bring your own provider:** OpenAI-compatible APIs (OpenAI, OpenRouter, Ollama, and others), the Anthropic API, and Google Gemini. Sampling parameters, retries, fallback models, and cost estimates are configurable. Keys are encrypted at rest.
- **Streaming chat:** stop, regenerate, edit and resend, Markdown with syntax highlighting, search, pin, and Markdown or JSON export.
- **Projects and organisation:** project instructions and opt-in shared files, branching, archive, pinned messages, feedback, and attachments (images go to vision models).
- **Agent mode:** file, command, web, and skill tools with three permission policies: ask every time, trusted workspace, and read-only.
- **Isolated sandbox:** each command runs in fresh Linux namespaces with no network, no capabilities, and a read-only root filesystem.
- **Workspace:** file browser and editor, uploads, image and document preview, interactive terminal, checkpoints with diff and restore.
- **Web research:** page reader and optional search, with numbered source cards.
- **Skills:** import or write reusable instructions and scripts, and test them in a throwaway sandbox.
- **Usage tracking:** provider-reported tokens and latency.
- **Two languages:** English and Bahasa Indonesia, switchable at any time and saved per account.
- **Agents and activity:** saved agents with server-enforced tool limits, their run history, and a log of security-relevant actions.
- **Light, dark, and system themes**, with a responsive layout for desktop, tablet, and mobile.

## Requirements

- Linux with unprivileged user namespaces enabled (the sandbox does not run on macOS or Windows natively)
- Node.js 22.22 or later
- Python 3 (for the interactive terminal)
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

Open <http://localhost:5173>, create an account, and add a provider under **Settings → Manage providers**.

Development needs no configuration: it uses an embedded PostgreSQL database and generates an encryption key in `data/`.

## Production

```bash
cp .env.example .env    # set MASTER_KEY and POSTGRES_PASSWORD
docker compose up --build -d
```

The application listens on `127.0.0.1:3000`. Put a TLS reverse proxy in front of it. See the [deployment guide](docs/DEPLOYMENT.md).

## Adding a provider

| Service | API type | Base URL |
| --- | --- | --- |
| OpenAI | OpenAI-compatible | `https://api.openai.com/v1` |
| OpenRouter | OpenAI-compatible | `https://openrouter.ai/api/v1` |
| Anthropic | Anthropic | `https://api.anthropic.com/v1` |
| Ollama (local) | OpenAI-compatible | `http://localhost:11434/v1` (requires `ALLOW_PRIVATE_PROVIDER_URLS=true`) |

Use **Test connection** to verify the key, then enter or pick a model ID in the chat header. Agent mode needs a model that supports tool calling.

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
- [Specification audit](docs/SPEC_AUDIT.md)
