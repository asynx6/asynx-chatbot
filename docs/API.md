# API reference

Base path `/api`. JSON bodies. Authentication uses the `asx_session` cookie. Every non-GET request must send `x-requested-with: asynxchat`. Request schemas are defined in [`packages/shared`](../packages/shared/src/index.ts).

Errors have the form `{ "code": "not_found" }`. Resources owned by another user return `404`.

| Method and path | Description |
| --- | --- |
| `GET /health` | Liveness and database check |
| `POST /auth/register`, `POST /auth/login` | `{ email, password }`; password of 10 characters or more on registration |
| `POST /auth/logout`, `POST /auth/logout-all` | End one or all sessions |
| `GET /me`, `PATCH /settings` | Profile; `{ language: "en" \| "id", theme, instructions }` |
| `DELETE /account` | `{ password }`; removes all data |
| `GET, POST /providers` · `PUT, DELETE /providers/:id` | `{ name, kind: "openai" \| "anthropic" \| "gemini", baseUrl, apiKey?, defaultModel, settings?, headers? }`. Header values are never returned, only `headerNames` |
| `PATCH /providers/:id/favorites` | `{ model, favorite }` |
| `GET /providers/:id/models` | List models; also the connection test |
| `GET, POST /projects` · `PUT, DELETE /projects/:id` | `{ name, description, instructions, archived }`. Deleting keeps the conversations and removes the shared files |
| `GET /conversations?q=&archived=` · `POST /conversations` | Search or create; create takes `{ projectId?, sharedFiles? }` |
| `GET, PATCH, DELETE /conversations/:id` | Read with messages; `PATCH` takes `{ title, pinned, archived, instructions, projectId, sharedFiles }`; delete |
| `POST /conversations/:id/branch` | `{ messageId }`; copies the history up to that message into a new conversation |
| `PATCH /conversations/:id/messages/:messageId` | `{ pinned?, feedback? }`; feedback is -1, 0, or 1 |
| `GET /conversations/:id/export?format=md\|json` | Download |
| `POST /conversations/:id/runs` | Start a run (event stream) |
| `POST /conversations/:id/stop` | Stop the active run or command |
| `POST /conversations/:id/approvals/:stepId` | `{ approved }` |
| `GET /conversations/:id/files` | List workspace files |
| `GET, PUT, DELETE /conversations/:id/file` | `?path=` for read and delete; `{ path, content, encoding }` for write. Reading a PDF, DOCX, XLSX, PPTX, or ZIP returns extracted text |
| `GET /conversations/:id/raw?path=` | Download, or inline for raster images |
| `POST /conversations/:id/commands` | `{ command }` (event stream) |
| `GET, POST /conversations/:id/checkpoints` | List or create |
| `GET …/checkpoints/:checkpointId/diff` · `POST …/restore` · `DELETE …/:checkpointId` | Compare, restore, delete |
| `POST /conversations/:id/terminal` | `{ cols, rows }`; opens a shell (event stream; the first event carries `terminalId`) |
| `POST /conversations/:id/terminal/:terminalId` | `{ data?, size? }`; keyboard input and resize |
| `GET, POST /skills` · `PUT, PATCH, DELETE /skills/:id` | Manage skills; `PATCH` takes `{ enabled }` |
| `GET /skills/:id/export` · `POST /skills/:id/test` | Download the manifest; run `{ file }` in a throwaway sandbox (event stream) |
| `GET /usage` | Totals per provider and model, including first-token time, cached and reasoning tokens, and estimated cost |

## Runs

```json
{ "content": "text", "providerId": "uuid", "model": "model-id", "mode": "chat", "policy": "ask" }
```

`mode` is `chat` or `agent`. `policy` is `ask`, `auto`, or `readonly`. Omit `content` to regenerate the last answer. Add `editMessageId` to replace a user message and everything after it. `attachments` lists up to 8 workspace paths to send with `content`; upload the files first. Images go to the model as images, documents as extracted text, other text as is (30,000 characters per file).

## Provider settings

`settings` takes `temperature`, `topP`, `maxOutputTokens`, `frequencyPenalty`, `presencePenalty`, `reasoningEffort` (OpenAI-compatible only), `timeoutSeconds`, `retries`, `stream`, `vision`, `tools`, `fallbackModels` (up to 3) and `models` (`id`, `favorite`, `note`, `contextWindow`, `inputPrice`, `outputPrice`). Penalties are not sent to Anthropic. Requests are retried on 429, 5xx, and connection failures before any output. A fallback model is tried only when the selected one fails before showing anything. Cost is estimated only when both prices were entered.

## Projects and shared files

Each conversation has its own workspace. With `sharedFiles` set, it works in the project's workspace instead, and only one run, command, or file write can use that directory at a time. Checkpoints belong to the directory they were taken from. Instructions apply in this order: user settings, project, conversation.

A branch with its own workspace gets a copy of the files **as they are now**, not as they were at the chosen message.

## Events

Each frame is `data: <json>`. Run events: `message.started`, `message.delta`, `tool.updated`, `tool.output`, `message.completed`. Command and terminal events: `ready`, `output`, `exit`, `error`.

Events are not replayable. After a disconnect the run is stopped and the partial message is stored as `interrupted`.
