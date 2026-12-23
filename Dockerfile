# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
# The codegraph skill's CLI. Installed under /usr/local so sandboxed commands can run it.
RUN npm install -g --no-audit --no-fund @colbymchenry/codegraph@1.6.7
# Tools available to sandboxed commands. unshare, setpriv, prlimit and pivot_root ship with util-linux.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 util-linux procps \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
COPY apps/api/migrations ./apps/api/migrations
COPY apps/runner/sandbox-init.sh ./apps/runner/sandbox-init.sh
COPY skills ./skills
# Named volumes inherit this ownership on first use.
RUN mkdir -p /data/workspaces /data/run && chown -R node:node /data && chmod 700 /data/run
USER node
EXPOSE 3000
CMD ["node", "dist/api.js"]
