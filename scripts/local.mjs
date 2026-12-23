// Runs AsynxChat for one person on their own computer (Windows, macOS or Linux):
// the terminal and the assistant's commands run directly on this machine, without a sandbox.
process.env.TERMINAL_MODE = "host";
process.env.HOST = "127.0.0.1";
console.log("AsynxChat (local mode): commands run directly on this computer.\nOpen http://localhost:" + (process.env.PORT ?? 3000));
await import("./start.mjs");
