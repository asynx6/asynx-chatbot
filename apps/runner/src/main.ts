import path from "node:path";
import { startRunner } from "./server.js";

const dataDir = path.resolve(process.env.DATA_DIR ?? "data");
const socket = process.env.RUNNER_SOCKET ?? path.join(dataDir, "run", "runner.sock");

await startRunner(socket, path.join(dataDir, "workspaces"));
console.log(JSON.stringify({ level: "info", msg: "runner listening", socket }));
