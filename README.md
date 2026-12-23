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
- **Skills:** ten built-in packs, installed by default. See [Built-in skills](#built-in-skills).
- **Limits:** 5 MB per file, 100 MB per workspace. Running replies and agent runs stop when the page is closed. With two tabs open, the last change wins.

## Built-in skills

The skills were written for Claude Code and similar agents. They are stored in `skills/` at the commits listed in `skills/packs.json`, with their licenses (`node scripts/vendor-skills.mjs` fetches them again).

| Pack | Source | Notes |
| --- | --- | --- |
| Humanizer | [blader/humanizer](https://github.com/blader/humanizer) | |
| Rust Anything | [erkamyaman/rust-anything](https://github.com/erkamyaman/rust-anything) | Guidance only: its CLI and a Rust toolchain are not installed |
| Superpowers | [obra/superpowers](https://github.com/obra/superpowers) | No subagents or git worktrees |
| CodeGraph | [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | Runs the `codegraph` CLI in the sandbox |
| Understand Anything | [KnowifyLab/Understand-Anything](https://github.com/KnowifyLab/Understand-Anything) | Workflows only: no graph scripts or dashboard |
| Cybersecurity Skills | [mukul975/Anthropic-Cybersecurity-Skills](https://github.com/mukul975/Anthropic-Cybersecurity-Skills) | Procedures only: the sandbox has no network or security tools |
| Karpathy Guidelines | [multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) | Applied to every request while installed |
| ECC | [affaan-m/ECC](https://github.com/affaan-m/ECC) | Skills only: no hooks, commands or subagents |
| UI/UX Pro Max | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Search script runs in the sandbox |
| Stitch Skills | [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills) | Screen generation needs Google's Stitch MCP server, which is not connected |

The model sees a short index and loads a skill with the `find_skills` and `read_skill` tools. Typing `/skill-name` loads one directly, which also works with models that cannot call tools.

CodeGraph is included in the Docker image. For a single-host install, add it with `sudo npm install -g --prefix /usr/local @colbymchenry/codegraph@1.6.7`.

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
| `npm run test:e2e` | Browser tests of the whole app and of each feature (need CodeGraph installed as above; `npm run build` and `npx playwright install chromium` first) |
| `npm run check` | Type check, lint, tests, and build |

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Security and threat model](SECURITY.md)
- [API reference](docs/API.md)
- [Deployment, backup, and troubleshooting](docs/DEPLOYMENT.md)
- [Implementation status](IMPLEMENTATION_STATUS.md)
- [Roadmap](ROADMAP.md)
