# Security

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository. Do not open a public issue.

## Threat model

**Assets:** provider API keys, account credentials, conversations, workspace files, and the host.

**Untrusted input:** user input, model output, tool calls, uploaded files, command output, web search results, and provider responses.

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Command escapes to the host | User, mount, PID, network, IPC, and UTS namespaces; `pivot_root` to a read-only root; all capabilities dropped; `no_new_privs`; nested user namespaces disabled | **Shared kernel, no seccomp or AppArmor profile.** A kernel vulnerability could allow escape. Not equivalent to a microVM. |
| Cross-conversation or cross-user access | Each sandbox mounts only its own directory; every route checks ownership in SQL | No database row-level security yet |
| Malicious symlinks in a workspace | The API walks paths through directory descriptors with `O_NOFOLLOW`; symlinks are never listed or read | Linux-specific code |
| Network exfiltration from the sandbox | No network interface in the namespace | None known for direct network access |
| Resource exhaustion | Time, output, CPU, process, data-segment, file-size, and open-file limits; runner concurrency cap; container memory and PID limits | **No hard disk quota or cgroup limit per command.** Commands can fill the data volume. Workspace quotas are enforced only on API writes and checkpoints. |
| Malicious documents | Parsed inside the sandbox with time, size, page, and expansion limits | Parser bugs are contained only as well as the sandbox |
| Malicious skills | Installing runs nothing; declared permissions and files are shown first; test runs use a throwaway sandbox | **Permissions are declarations, not enforcement** of what the agent does after reading the instructions. Approvals still apply |
| SSRF through pages the agent opens | Public addresses only, checked on every redirect hop; approval required unless the workspace is trusted | A page URL can carry data out. Review URLs before approving |
| Stolen provider keys | AES-256-GCM, bound to user and provider; never returned to clients; not sent to a new origin without re-entry | Anyone with both the database and `MASTER_KEY` can decrypt |
| SSRF through provider URLs | Private and reserved addresses rejected at connect time; redirects refused | Disabled by `ALLOW_PRIVATE_PROVIDER_URLS=true` |
| CSRF | `SameSite=Strict`, required custom header, `Origin` check | `COOKIE_SAMESITE=none` removes the first layer |
| XSS through model output | Raw HTML not rendered; strict CSP; SVG and HTML never served inline; inline styles are allowed for the terminal emulator, inline scripts are not; remote images shown as links | Depends on the Markdown library |
| Credential attacks | scrypt, rate limits, hashed session tokens, `HttpOnly` cookies | No multi-factor authentication or account lockout |
| Shared project files | Off by default, switched on per conversation and audit-logged; one writer at a time; checkpoints cannot be restored into another directory | Anything one conversation writes, including content planted by prompt injection, is read by the others that share the project. |
| Prompt injection | Tool output is declared untrusted; risky tools need approval; the model cannot change the policy | **Prompt injection cannot be fully prevented.** In *Trusted workspace* mode, injected instructions can modify workspace files without approval. |

## Before exposing AsynxChat to untrusted users

The current isolation is suitable for personal and trusted-team use. For public or multi-tenant use, first:

1. Run the runner inside a dedicated virtual machine, or replace it with a gVisor or microVM backend.
2. Put workspaces on a filesystem with enforced quotas.
3. Set `ALLOW_REGISTRATION=false` and keep `ALLOW_PRIVATE_PROVIDER_URLS=false`.

The Compose file runs the **runner container** with `seccomp`, AppArmor, and masked system paths disabled, because namespace creation requires it. That container has no network and no secrets, but the relaxation increases the impact of a kernel or runtime vulnerability.

The sandbox can read the host's (or runner image's) `/usr`. Do not store secrets there.

## Cookie-less preview mode

`SESSION_HEADER=true` also accepts the session token in an `x-session-token` header and returns it at sign-in, for embedded previews that drop cookies. Page scripts can read that token, so it loses the `HttpOnly` protection. It is off by default; do not enable it in production.
