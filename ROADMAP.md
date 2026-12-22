# Roadmap

## Next
The full gap list and its order are in the [specification audit](docs/SPEC_AUDIT.md). First: verify web search against the live service, then projects, attachments, and branching.

## Hardening
- seccomp filter, cgroup limits, and disk quotas for the sandbox; optional gVisor or microVM backend
- PostgreSQL row-level security
- Account lockout, multi-factor authentication, password change
- Job queue and worker to allow multiple API instances; resumable event streams
- Metrics, audit log viewer, `MASTER_KEY` rotation

## Workspace
- Projects with shared files and instructions
- Code editor with tabs and search, file rename and move
- Per-workspace network allowlist
- Git integration with a credential broker
- Plan mode, "always allow" rules, subagents

## Platform
- MCP hub, memory manager, prompt studio, artifacts library
- Model library with capabilities and cost estimates
- Multimodal input, global search, command palette, conversation branching
