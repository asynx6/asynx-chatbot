import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
if (process.platform === "win32" && config.terminalMode !== "host") {
  console.error("Windows has no Linux sandbox. Start with `npm run start:local` (commands run on this computer), or use Docker.");
  process.exit(1);
}
const app = await buildApp(config, { logger: true });
await app.listen({ port: config.port, host: config.host });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
