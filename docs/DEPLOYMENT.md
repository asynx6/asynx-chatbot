# Deployment and operations

## Docker Compose

```bash
cp .env.example .env
# MASTER_KEY:        openssl rand -base64 32
# POSTGRES_PASSWORD: openssl rand -hex 24
docker compose up --build -d
./scripts/compose-smoke.sh   # optional; creates a test account and file
```

On hosts that restrict user namespaces (Ubuntu 23.10+), set `kernel.apparmor_restrict_unprivileged_userns=0` in `/etc/sysctl.d/`.

## Reverse proxy

Terminate TLS in front of port 3000 and preserve the `Host` header. Disable response buffering for streaming. Example `Caddyfile`:

```text
chat.example.com {
    reverse_proxy 127.0.0.1:3000 {
        flush_interval -1
    }
}
```

Set `TRUST_PROXY=true` and `APP_ORIGINS=https://chat.example.com`.

Production cookies are `Secure`, so sign-in works over HTTPS or `http://localhost` only.

## Scaling

Run **one** API instance: active runs and approvals are held in memory. The runner executes up to four commands at once; adjust the container's CPU and memory limits to suit.

## Backup and restore

Back up three items together: the database, the workspace volume, and `MASTER_KEY`. Without the key, stored provider keys cannot be recovered.

Stop the API first so files and database agree. `docker-compose.yml` sets the project name to `autonix`, so volume names start with `autonix_` (check with `docker volume ls`).

```bash
docker compose stop api runner
docker compose exec -T db pg_dump -U asynx -Fc asynx > asynx.dump
for v in workspaces; do
  docker run --rm -v autonix_$v:/v -v "$PWD":/b alpine tar czf /b/$v.tgz -C /v .
done
docker compose start runner api
```

Restore:

```bash
docker compose stop api runner
docker compose exec -T db pg_restore -U asynx -d asynx --clean --if-exists < asynx.dump
for v in workspaces; do
  docker run --rm -v autonix_$v:/v -v "$PWD":/b alpine tar xzf /b/$v.tgz -C /v
done
docker compose start runner api
```

### Upgrading from an earlier install

Before the project name was fixed, volumes were prefixed with the folder name (for example `asynx-chatbot_`). Starting the new version would create empty volumes and leave the old data behind. Either keep the old name by putting `COMPOSE_PROJECT_NAME=asynx-chatbot` in `.env` (and use it instead of `autonix_` above), or back up with the old names and restore into the new ones.

## Secret rotation

Provider keys: edit the provider and enter a new key. `MASTER_KEY` rotation is not automated; after changing it, every provider key must be entered again.

## Troubleshooting

| Symptom | Cause and action |
| --- | --- |
| "The sandbox is not available" | The runner is down, or namespaces are blocked. Check `docker compose logs runner` and the sysctl above. |
| `unshare: Operation not permitted` | Host or container policy blocks user namespaces. |
| "The request origin was rejected" | The proxy rewrites `Host`; preserve it or set `APP_ORIGINS`. |
| "Your browser blocked the session cookie" | Plain HTTP with secure cookies, or the app is embedded in another site. Use HTTPS and open it directly. |
| "Private and local addresses are blocked" | Set `ALLOW_PRIVATE_PROVIDER_URLS=true` for local model servers. |
| Container cannot reach Ollama on the host | `localhost` is the container itself; use a reachable host address. |
| Upload errors | Files are limited to 5 MB each and 100 MB per workspace. |
