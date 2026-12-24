<img src="apps/web/public/brand/mark.png" width="96" alt="">

# Autonix

*Intelligence. In Action.*

**Your AI workspace. Your tools. Your control.**

Autonix is a self-hosted AI workspace: chat, projects, skills, agents, activity, terminal, files, web research and settings. Connect any OpenAI-compatible provider; agents work on your files inside an isolated sandbox.

The web interface in `apps/web` is the design from the `asynxchat-ui-ux-redesign` branch. Its pages and components are used directly; the data layer in `src/lib` talks to this server.

![Agent mode](docs/screenshots/agent-run.png)

![Agents working together](docs/screenshots/agent-team.png)

## How it works

- **No sign-in screen.** Each browser gets its own private account on first visit. Clearing the browser's storage loses access to that account.
- **Saved on the server:** settings (including API keys, encrypted at rest), conversations, projects, agents, run history and files.
- **Providers:** any OpenAI-compatible `/chat/completions` endpoint. Nothing is preinstalled: a new account has no model, chats, files, projects or agents.
- **Agent mode and agents:** list, read and write files, send files back to the chat as attachments (images, video, audio, PDF, zip and any other file), run sandboxed commands, read web pages. Your Tools and Permissions settings decide what is offered and what asks first.
- **Terminal:** in the sandbox (Linux, no network) or, in local mode, directly on your computer with bash or PowerShell. `cd` carries over between commands. See [Terminal](#terminal).
- **Web search and Research:** every chat mode, and every agent with the Web search tool, searches when the question needs it; there is no button to press (turn it off under **Settings → Tools**). There is no search API or key. The server's own browser reads DuckDuckGo (then Bing or Brave), and Research plans several searches, reads the pages, searches again for gaps and writes a cited report. Search engines can block automated visits, especially from data-centre addresses; a home connection works best.
- **Browser tools:** the assistant can open, click, type, take screenshots and read console and network errors, including pages in your workspace (`workspace:index.html`) and, in local mode, apps on `localhost` (other devices on your network stay blocked).
- **Which browser:** local and development runs use [CloakBrowser](https://github.com/CloakHQ/CloakBrowser) 0.6.5 (downloads ~200 MB into `data/cloakbrowser` on first use) and fall back to Chromium, Chrome or Edge; production (`NODE_ENV=production`) uses Chromium, because CloakBrowser's license does not allow offering it to other people. Run `npm run setup:browser` if no browser is installed.
- **Skills:** install from the catalog, from any repository link or by upload; type `/` in a chat to use one, or just name it in your message ("write this with humanizer"). See [Skills](#skills).
- **MCP servers:** connect more tools in **Settings → MCP servers**. See [MCP servers](#mcp-servers).
- **Agent teams:** every agent has an ID (shown on its card) and its own folder, `agents/<id>/`; `shared/` is common. Agents, and the chat in Agent mode, can ask other agents for help with `ask_agent`, at most 8 requests per run and 3 agents deep. Each agent also has its own browser tab. The folders prevent accidental overwrites; they are not a security boundary, because terminal commands can reach the whole workspace.
- **Subagents:** in Ask and Agent mode, and in agent runs, the model can split a task among up to 4 temporary helpers that work at the same time (`run_subagents`, at most 8 per run). They use the same model and tools, cannot start further helpers, and can be turned off in **Settings → Tools**. Each one costs extra model requests.
- **Limits:** 5 MB per file, 100 MB per workspace. Running replies and agent runs stop when the page is closed. With two tabs open, the last change wins.

## Skills

Nothing is preinstalled. **Install** clones the repository into `data/skills/`; **Uninstall** deletes that folder.

- **Catalog:** ten packs on the Skills page.
- **Your own:** **Add skill** takes a public https repository link (also a `/tree/<branch>/<folder>` link) or a `SKILL.md` / `.zip` upload.
- **In chat:** "install skill ini dong https://github.com/owner/repo". The assistant asks for approval before installing or removing (needs a model with tool calling).
- **Use:** type `/` for a searchable list. A valid `/name` turns blue and loads that skill, also with models without tool calling.

Skills are third-party instructions that the assistant follows, and some ship scripts. Install only sources you trust.

| Pack | Source | Notes |
| --- | --- | --- |
| Humanizer | [blader/humanizer](https://github.com/blader/humanizer) | |
| Rust Anything | [erkamyaman/rust-anything](https://github.com/erkamyaman/rust-anything) | Guidance only: its CLI and a Rust toolchain are not installed |
| Superpowers | [obra/superpowers](https://github.com/obra/superpowers) | No subagents |
| CodeGraph | [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | Installs the `codegraph` CLI from npm |
| Understand Anything | [KnowifyLab/Understand-Anything](https://github.com/KnowifyLab/Understand-Anything) | Workflows only: no graph scripts or dashboard |
| Cybersecurity Skills | [mukul975/Anthropic-Cybersecurity-Skills](https://github.com/mukul975/Anthropic-Cybersecurity-Skills) | |
| Karpathy Guidelines | [multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) | Applied to every request while installed |
| ECC | [affaan-m/ECC](https://github.com/affaan-m/ECC) | Skills only: no hooks, commands or subagents |
| UI/UX Pro Max | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Search script needs Python 3 |
| Stitch Skills | [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills) | Screen generation needs a Stitch MCP server |

## Terminal

| | Local mode | Sandbox mode |
| --- | --- | --- |
| Start | `npm run start:local` | `npm start` or Docker |
| Runs on | Windows, macOS, Linux | Linux only |
| Shell | PowerShell or bash, on your computer | `sh` in an isolated namespace |
| Network | Yes | No |
| Access | Everything your user account can access | Only the workspace |

**Windows** (PowerShell), with [Node.js 22.22+](https://nodejs.org) and [Git](https://git-scm.com/download/win) installed:

```powershell
git clone https://github.com/asynx6/autonix.git
cd autonix
npm ci
npm run build
npm run start:local
```

**Linux or macOS:** the same commands. Open <http://localhost:3000>.

Commands start in your workspace folder (`data/workspaces/<id>`); use `cd` to work elsewhere. In chat, switch the mode to **Agent** so the assistant can write files and run commands; it asks first unless you allow it under **Settings → Permissions**.

Local mode has no sandbox, so it only listens on `127.0.0.1`. Do not put it behind a proxy or tunnel.

## MCP servers

In **Settings → MCP servers**, add a URL server (Streamable HTTP or SSE, with optional headers) or a command server such as `npx -y @playwright/mcp@latest`, then **Test connection**. Their tools are offered to the model (not in Plan mode), and each use asks first unless you allow that server.

Command servers run outside the sandbox. They work in local mode; on a server set `ALLOW_STDIO_MCP=true` only if everyone who can open the app may run programs on it.

## Research evaluation

`tests/eval/questions.json` holds ten manual questions across six kinds (latest facts, comparison, Indonesian topics, technical, conflicting sources, unanswerable). `tests/eval/run.mjs` runs them against a live server and records, per mode, sources and domains, % of verified citations, tokens, duration and a judge model's 1–5 grades for accuracy, completeness and source quality. It is manual and not part of CI.

```bash
# Server: BROWSER_ENGINE=chromium or cloak, RESEARCH_RATE_LIMIT=100 (10 questions per mode)
EVAL_BASE_URL=https://api.example.com/v1 EVAL_API_KEY=sk-... EVAL_MODEL=model-name \
  AUTONIX_URL=http://localhost:3000 EVAL_MODES=quick,deep EVAL_LABEL=current \
  node tests/eval/run.mjs
```

The summary table is printed and the full result is saved to `tests/eval/results-<label>.json`. Optional variables: `EVAL_PROVIDER_NAME`, `EVAL_JUDGE_BASE_URL`, `EVAL_JUDGE_API_KEY`, `EVAL_JUDGE_MODEL`, `EVAL_TIMEOUT_MS`, `EVAL_IDS` (subset of question ids).

For the baseline, run the old single-loop research from commit `a48c76c` on another port and point the same script at it with `--baseline` (it streams SSE from `POST /api/research`, so claims and token counts are `n/a`):

```bash
git worktree add ../autonix-base a48c76c
# start the baseline server on :3001 the same way as a dev server
EVAL_BASELINE=1 EVAL_LABEL=baseline AUTONIX_URL=http://localhost:3001 \
  EVAL_BASE_URL=https://api.example.com/v1 EVAL_API_KEY=sk-... EVAL_MODEL=model-name \
  node tests/eval/run.mjs
```

## Requirements

- Node.js 22.22 or later, and Git
- Python 3 for skills that ship Python scripts
- Sandbox mode only: Linux with unprivileged user namespaces and `util-linux` 2.36 or later (`unshare`, `setpriv`, `prlimit`, `pivot_root`)

On Ubuntu 23.10 and later, AppArmor restricts user namespaces by default:

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

This lowers a host-wide protection. Read [SECURITY.md](SECURITY.md) first.

## Quick start

```bash
git clone https://github.com/asynx6/autonix.git
cd autonix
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
| `npm run start:local` | Start with the terminal running on this computer |
| `npm run test:e2e` | Browser tests (`npm run build` and `npx playwright install chromium` first; needs access to GitHub and npm) |
| `npm run check` | Type check, lint, tests, and build |

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Security and threat model](SECURITY.md)
- [API reference](docs/API.md)
- [Deployment, backup, and troubleshooting](docs/DEPLOYMENT.md)
- [Implementation status](IMPLEMENTATION_STATUS.md)
- [Roadmap](ROADMAP.md)
