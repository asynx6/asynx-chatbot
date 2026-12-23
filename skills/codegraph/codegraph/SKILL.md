---
name: codegraph
description: Index the workspace code and query it - find symbols, callers, callees, impact of a change, and the source relevant to a task. Use when asked how code works, where something is used, or what a change would break.
---

# CodeGraph

CodeGraph is a CLI that builds a local index of the code in the workspace. Run it with `run_command`.

1. Index once (writes `.codegraph/` in the folder): `codegraph init .`. At the workspace root use `codegraph init . --force`, because the root is also the sandbox home folder.
2. After files change: `codegraph sync .`
3. Query:
   - `codegraph query <name>` find symbols
   - `codegraph explore "<question or names>"` relevant source and call paths in one shot
   - `codegraph node <symbol or file>` one symbol with its callers and callees
   - `codegraph callers <symbol>` / `codegraph callees <symbol>`
   - `codegraph impact <symbol>` what a change would affect
   - `codegraph files` indexed file structure

Report only what the commands print. If `codegraph` is not found, say it is not installed on this server.
