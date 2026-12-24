import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  databaseUrl: string | undefined;
  runnerSocket: string;
  masterKey: Buffer;
  cookieSecure: boolean;
  cookieSameSite: "strict" | "none";
  allowedOrigins: string[];
  frameAncestors: string;
  allowPrivateProviderUrls: boolean;
  allowRegistration: boolean;
  /** Trust X-Forwarded-For from a reverse proxy, so rate limits apply per client. */
  /** Cookie-less sessions for embedded previews. The token is readable by page scripts. */
  sessionHeader: boolean;
  trustProxy: boolean;
  /** "sandbox": commands run in isolated Linux namespaces. "host": directly on this computer. */
  terminalMode: "sandbox" | "host";
  /** MCP servers started as local programs run outside the sandbox, so they are opt-in. */
  allowStdioMcp: boolean;
  /** The browser used for search, research and browser tools. "off" disables them. */
  browserEngine: "cloak" | "chromium" | "off";
  browserPath: string | undefined;
  /** Whether that browser may open localhost, to test local apps. Private networks stay blocked. */
  allowLoopbackBrowsing: boolean;
  /** Replaces the search engines; "{q}" stands for the query. */
  searchUrl: string | undefined;
  /** SearXNG instance (JSON API must be enabled). Tried before the other providers. */
  searxngUrl: string | undefined;
  /** Starts of research runs allowed per minute and client. */
  researchRateLimit: number;
  /** Tavily API key. Tried after SearXNG, before scraping. */
  tavilyApiKey: string | undefined;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

/** In development a random key is generated once; production must supply MASTER_KEY. */
function loadMasterKey(env: NodeJS.ProcessEnv, dataDir: string): Buffer {
  let encoded = env.MASTER_KEY;
  if (!encoded) {
    if (env.NODE_ENV === "production") throw new Error("MASTER_KEY is required in production");
    const file = path.join(dataDir, "master.key");
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(file, randomBytes(32).toString("base64"), { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    encoded = readFileSync(file, "utf8").trim();
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("MASTER_KEY must be 32 bytes, base64 encoded");
  return key;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = path.resolve(env.DATA_DIR ?? "data");
  const sameSite = env.COOKIE_SAMESITE === "none" ? "none" : "strict";
  const host = env.HOST ?? "127.0.0.1";
  const terminalMode = env.TERMINAL_MODE === "host" ? "host" : "sandbox";
  // There is no sign-in: anyone who can open the app would get this computer's shell.
  if (terminalMode === "host" && !LOOPBACK.has(host)) throw new Error("TERMINAL_MODE=host only works with HOST=127.0.0.1");
  return {
    terminalMode,
    // CloakBrowser's license does not cover offering it to others, so production servers default to Chromium.
    browserEngine: env.BROWSER_ENGINE === "off" || env.BROWSER_ENGINE === "chromium" || env.BROWSER_ENGINE === "cloak"
      ? env.BROWSER_ENGINE : env.NODE_ENV === "production" ? "chromium" : "cloak",
    browserPath: env.BROWSER_PATH || undefined,
    allowLoopbackBrowsing: terminalMode === "host",
    searchUrl: env.SEARCH_URL || undefined,
    researchRateLimit: Math.max(1, Number(env.RESEARCH_RATE_LIMIT) || 10),
    searxngUrl: env.SEARXNG_URL || undefined,
    tavilyApiKey: env.TAVILY_API_KEY || undefined,
    allowStdioMcp: terminalMode === "host" || env.ALLOW_STDIO_MCP === "true",
    port: Number(env.PORT ?? 3000),
    host,
    dataDir,
    databaseUrl: env.DATABASE_URL || undefined,
    runnerSocket: env.RUNNER_SOCKET ?? path.join(dataDir, "run", "runner.sock"),
    masterKey: loadMasterKey(env, dataDir),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : env.NODE_ENV === "production",
    cookieSameSite: sameSite,
    allowedOrigins: (env.APP_ORIGINS ?? "").split(",").map((v) => v.trim()).filter(Boolean),
    frameAncestors: env.FRAME_ANCESTORS ?? "'none'",
    allowPrivateProviderUrls: env.ALLOW_PRIVATE_PROVIDER_URLS === "true",
    allowRegistration: env.ALLOW_REGISTRATION !== "false",
    trustProxy: env.TRUST_PROXY === "true",
    sessionHeader: env.SESSION_HEADER === "true",
  };
}
