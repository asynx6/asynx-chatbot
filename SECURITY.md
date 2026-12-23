# Security

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository. Do not open a public issue.

## Threat model

**Assets:** provider API keys, session tokens, conversations, workspace files, and the host.

**Untrusted input:** user input, model output, tool calls, uploaded files, command output, web search results, pages opened in the browser, and provider responses.

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Command escapes to the host | User, mount, PID, network, IPC, and UTS namespaces; `pivot_root` to a read-only root; all capabilities dropped; `no_new_privs`; nested user namespaces disabled | **Shared kernel, no seccomp or AppArmor profile.** A kernel vulnerability could allow escape. Not equivalent to a microVM. |
| Cross-user access | Each account has its own workspace directory and saved state; a sandbox mounts only its own directory | Accounts are bound to a browser; there is no password, recovery or sign-out. No database row-level security |
| Malicious symlinks in a workspace | The API walks paths through directory descriptors with `O_NOFOLLOW`; symlinks are never listed or read | Linux-specific code |
| Network exfiltration from the sandbox | No network interface in the namespace | None known for direct network access |
| Resource exhaustion | Time, output, CPU, process, data-segment, file-size, and open-file limits; runner concurrency cap; container memory and PID limits | **No hard disk quota or cgroup limit per command.** Commands can fill the data volume. Workspace quotas apply to uploads and file tools only |
| SSRF through pages a model opens | Public addresses only, checked on every redirect hop; follows the Network permission | A page URL can carry data out. Review URLs before approving |
| Stolen provider keys | Saved settings are AES-256-GCM encrypted, bound to the account | **Keys are returned to the owner's browser** (the settings page shows them), so a script on the page could read them. Anyone with both the database and `MASTER_KEY` can decrypt |
| SSRF through provider URLs | Private and reserved addresses rejected at connect time; redirects refused | Disabled by `ALLOW_PRIVATE_PROVIDER_URLS=true` |
| CSRF | `SameSite=Strict`, required custom header, `Origin` check | `COOKIE_SAMESITE=none` removes the first layer |
| XSS through model output | Raw HTML not rendered; strict CSP, inline scripts only by hash; inline styles allowed for animations; files are never served as HTML | Depends on the Markdown library |
| Prompt injection | Tool output is declared untrusted; "Ask first" permissions require approval | **Prompt injection cannot be fully prevented.** With "Allow", injected instructions can change files or run commands without approval |

## Skills, MCP servers and local mode

- **Skills** are untrusted third-party instructions, sometimes with scripts. Installing one clones over https only, with hooks, symlinks and the host's git credentials disabled. The CodeGraph pack also runs `npm install`. Installing or removing through chat always asks first.
- **MCP servers** receive whatever the model sends them. Command servers are ordinary programs outside the sandbox and are disabled unless local mode or `ALLOW_STDIO_MCP=true`.
- **Local mode** (`npm run start:local`) has no sandbox: commands have your user's full access. It refuses to listen on anything but loopback and rejects other `Host` headers. Keep approval on for commands you have not read.

## Before exposing Autonix to other people

**The server's browser** (search, research, `browser_*` tools) renders untrusted pages. On servers all its traffic goes through a loopback proxy that connects only to public addresses. In local mode it may also open `localhost` so it can test your apps; other private and network addresses stay blocked. This limits the browser only, not terminal commands. The `open_url` and `browser_*` tools follow the Network permission.

**Web search does not ask first.** A malicious file or page could try to make the model put private text into a search query, which then reaches the search engine. Turn search off under **Settings → Tools** when working with sensitive files. Chromium's own sandbox is used where the system allows it; in containers it often does not, so keep Chromium updated (rebuild the image).

**Anyone who can open the site can create an account and use the sandbox.** Put it behind your own access control (VPN or an authenticating proxy), or set `ALLOW_REGISTRATION=false` once your browsers are set up. For untrusted users also run the runner inside a dedicated virtual machine (or a gVisor/microVM backend) and put workspaces on a filesystem with quotas.

The Compose file runs the **runner container** with `seccomp`, AppArmor, and masked system paths disabled, because namespace creation requires it. That container has no network and no secrets, but the relaxation increases the impact of a kernel or runtime vulnerability.

The sandbox can read the host's (or runner image's) `/usr`. Do not store secrets there.

## Cookie-less preview mode

`SESSION_HEADER=true` also accepts the session token in an `x-session-token` header and returns it when the session is created, for embedded previews that drop cookies. Page scripts can read that token, so it loses the `HttpOnly` protection. It is off by default; do not enable it in production.
