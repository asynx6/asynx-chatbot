// Runs the runner and the API together on a single host. If either exits, both stop.
import { spawn } from "node:child_process";

// The runner gets no secrets: only what it needs to locate the data directory.
const runnerEnv = Object.fromEntries(
  ["PATH", "DATA_DIR", "RUNNER_SOCKET"].filter((name) => process.env[name]).map((name) => [name, process.env[name]]),
);
const children = [
  // In host mode there is no sandbox, so no runner.
  ...(process.env.TERMINAL_MODE === "host" ? [] : [spawn(process.execPath, ["dist/runner.js"], { stdio: "inherit", env: runnerEnv })]),
  spawn(process.execPath, ["dist/api.js"], { stdio: "inherit" }),
];
const stop = () => children.forEach((child) => child.kill("SIGTERM"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
// Wait for both children before exiting so the database can shut down cleanly.
for (const child of children) child.on("exit", (code) => { process.exitCode ||= code ?? 0; stop(); });
