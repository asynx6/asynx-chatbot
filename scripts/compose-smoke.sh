#!/usr/bin/env bash
# Verifies a running Compose stack: health, a browser session, files and sandboxed commands.
set -euo pipefail
base=http://localhost:3000
jar=$(mktemp)
h=(-fsS -b "$jar" -c "$jar" -H 'x-requested-with: asynxchat' -H 'content-type: application/json')

for _ in $(seq 60); do curl -fs "$base/api/health" >/dev/null && break; sleep 2; done
curl "${h[@]}" -d '{}' "$base/api/session" >/dev/null
curl "${h[@]}" -X PUT -d '{"name":"a.txt","data":"c2FuZGJveC1vaw=="}' "$base/api/files" >/dev/null
out=$(curl "${h[@]}" -d '{"command":"cat a.txt; id -un; python3 -c \"print(6*7)\""}' "$base/api/terminal")
echo "$out"
grep -q 'sandbox-ok' <<<"$out"
grep -q '42' <<<"$out"
grep -q '"code":0' <<<"$out"
# The built-in skills are mounted read-only and the codegraph CLI works in the image.
out=$(curl "${h[@]}" -d '{"command":"ls /opt/skills && mkdir -p p && echo \\"export function smokeFn() {}\\" > p/a.ts && cd p && codegraph init . >/dev/null && codegraph query smokeFn"}' "$base/api/terminal")
echo "$out"
grep -q 'cybersecurity' <<<"$out"
grep -q 'smokeFn' <<<"$out"
grep -q '"code":0' <<<"$out"
