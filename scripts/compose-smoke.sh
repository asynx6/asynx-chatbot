#!/usr/bin/env bash
# Verifies a running Compose stack: health, registration and a sandboxed command.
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
