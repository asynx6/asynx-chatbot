# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
# Tools available to sandboxed commands. unshare, setpriv, prlimit and pivot_root ship with util-linux.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git python3 util-linux procps chromium fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data BROWSER_PATH=/usr/bin/chromium
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
COPY apps/api/migrations ./apps/api/migrations
COPY apps/runner/sandbox-init.sh ./apps/runner/sandbox-init.sh
# Named volumes inherit this ownership on first use.
RUN mkdir -p /data/workspaces /data/run /data/skills && chown -R node:node /data && chmod 700 /data/run
USER node
EXPOSE 3000
CMD ["node", "dist/api.js"]
