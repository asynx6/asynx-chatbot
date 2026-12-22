#!/usr/bin/env bash
# Verifies a running Compose stack: health, registration, a sandboxed command, extraction and a terminal.
set -euo pipefail
base=http://localhost:3000
jar=$(mktemp)
h=(-fsS -b "$jar" -c "$jar" -H 'x-requested-with: asynxchat' -H 'content-type: application/json')

for _ in $(seq 60); do curl -fs "$base/api/health" >/dev/null && break; sleep 2; done
curl "${h[@]}" -d '{"email":"ci@example.com","password":"correct horse battery"}' "$base/api/auth/register" >/dev/null
id=$(curl "${h[@]}" -d '{}' "$base/api/conversations" | sed -E 's/.*"id":"([^"]+)".*/\1/')
out=$(curl "${h[@]}" -d '{"command":"echo sandbox-ok; id -un"}' "$base/api/conversations/$id/commands")
echo "$out"
grep -q 'sandbox-ok' <<<"$out"
grep -q '"exitCode":0' <<<"$out"

# Document extraction runs a bundled parser inside the sandbox.
curl "${h[@]}" -X PUT -d '{"path":"a.zip","content":"UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==","encoding":"base64"}' "$base/api/conversations/$id/file" >/dev/null
out=$(curl "${h[@]}" "$base/api/conversations/$id/file?path=a.zip")
echo "$out"
grep -q '"truncated":false' <<<"$out"

# Interactive terminal: open a shell, type into it, and read the pseudo-terminal name back.
log=$(mktemp)
curl "${h[@]}" -N -m 30 -d '{"cols":80,"rows":24}' "$base/api/conversations/$id/terminal" >"$log" &
shell=$!
for _ in $(seq 50); do grep -q terminalId "$log" && break; sleep 0.2; done
terminal=$(sed -nE 's/.*"terminalId":"([^"]+)".*/\1/p' "$log" | head -1)
curl "${h[@]}" -d '{"data":"tty; exit\n"}' "$base/api/conversations/$id/terminal/$terminal" >/dev/null
wait "$shell"
cat "$log"
grep -q '/dev/pts/' "$log"
