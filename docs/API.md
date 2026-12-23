# API

All requests other than `GET` need the header `x-requested-with: asynxchat`. `POST /api/session` creates (or renews) the browser's account; everything else needs that session.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Liveness |
| `POST /api/session` | `{ webSearch, sessionToken? }` |
| `GET /api/state`, `PUT /api/state/:key` | Saved `settings`, `chats`, `workspace` |
| `GET /api/files`, `GET /api/files/raw?name=` | List with text content; download |
| `PUT /api/files` | `{ name, data (base64), modified? }` |
| `DELETE /api/files?name=`, `POST /api/files/rename` | `{ from, to }` |
| `POST /api/terminal` | `{ command }` → `{ output, code }` |
| `POST /api/provider/test` | `{ name, baseUrl, apiKey }` |
| `POST /api/runs` | Server-sent events: `step`, `stepEnd`, `text`, `sources`, `approve`, `files`, `error`, `done` |
| `POST /api/runs/:id/approve` | `{ callId, approved }` |
| `POST /api/research` | Server-sent events: `sources`, `text`, `error`, `done` |
