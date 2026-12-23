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
# Installing a skill clones its repository; sandboxed commands then see it, read-only.
curl "${h[@]}" -d '{"id":"humanizer"}' "$base/api/skills/install" >/dev/null
curl "${h[@]}" -d '{"id":"codegraph"}' "$base/api/skills/install" >/dev/null
out=$(curl "${h[@]}" -d '{"command":"ls /opt/skills && mkdir -p p && echo \"export function smokeFn() {}\" > p/a.ts && cd p && /opt/skills/codegraph/node_modules/.bin/codegraph init . >/dev/null && /opt/skills/codegraph/node_modules/.bin/codegraph query smokeFn"}' "$base/api/terminal")
echo "$out"
grep -q 'humanizer' <<<"$out"
grep -q 'smokeFn' <<<"$out"
grep -q '"code":0' <<<"$out"
curl -fsS -b "$jar" -H 'x-requested-with: asynxchat' -X DELETE "$base/api/skills/humanizer" >/dev/null
out=$(curl "${h[@]}" -d '{"command":"ls /opt/skills"}' "$base/api/terminal")
if grep -q 'humanizer' <<<"$out"; then echo "uninstall left files behind"; exit 1; fi
# The browser used for search and research starts inside the hardened container.
docker compose exec -T api node -e "import('playwright-core').then(async ({chromium}) => { const b = await chromium.launch({ executablePath: process.env.BROWSER_PATH, chromiumSandbox: false }); const p = await b.newPage(); await p.setContent('<p>browser-ok</p>'); console.log(await p.innerText('p')); await b.close(); })"
