/** Host terminal mode: real commands on this computer. Runs on Linux, macOS and Windows. */
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client, fakeProvider, readEvents, testServer, textReply, toolReply, type FakeProvider } from "./helpers.js";

let server: Awaited<ReturnType<typeof testServer>>;
let provider: FakeProvider;
const windows = process.platform === "win32";

beforeAll(async () => {
  server = await testServer({ TERMINAL_MODE: "host" });
  provider = await fakeProvider();
});
afterAll(async () => {
  await provider.close();
  await server.close();
});

const browser = async () => {
  const api = client(server.base);
  await api.session();
  return api;
};
type Result = { output: string; code: number; cwd?: string };

describe("host terminal", () => {
  it("runs real commands, keeps the directory, and reports exit codes", async () => {
    const api = await browser();
    const exec = (command: string) => api.json<Result>("POST", "/api/terminal", { command });
    await exec(windows ? "New-Item -ItemType Directory sub | Out-Null; Set-Location sub" : "mkdir sub && cd sub");
    const where = await exec(windows ? "(Get-Location).Path" : "pwd");
    expect(where.output.trim()).toMatch(/[\\/]sub$/);
    expect(where.cwd).toMatch(/[\\/]sub$/);
    expect((await exec('node -e "console.log(6*7)"')).output).toContain("42");
    expect((await exec(windows ? "Write-Output 'halo é'" : "echo 'halo é'")).output.trim()).toBe("halo é");
    expect((await exec("exit 3")).code).toBe(3);
    expect((await exec("this-command-does-not-exist")).code).not.toBe(0);
  });

  it("does not pass server secrets to commands", async () => {
    process.env.POSTGRES_PASSWORD = "pg-secret";
    const result = await (await browser()).json<Result>("POST", "/api/terminal", { command: 'node -e "console.log(String(process.env.POSTGRES_PASSWORD))"' });
    delete process.env.POSTGRES_PASSWORD;
    expect(result.output.trim()).toBe("undefined");
  });

  it("lets the agent write, edit, run and read files", async () => {
    const api = await browser();
    provider.replies.push(
      toolReply("write_file", { path: "app/main.js", content: "console.log('old')\n" }),
      toolReply("edit_file", { path: "app/main.js", old_text: "old", new_text: "built-by-agent" }),
      toolReply("run_command", { command: "node app/main.js" }),
      toolReply("read_file", { path: "app/main.js" }),
      textReply("done"),
    );
    await readEvents(await api.request("POST", "/api/runs", {
      provider: { name: "Test", baseUrl: provider.url, apiKey: "sk-test" }, model: "model-a", system: "Be brief.",
      messages: [{ role: "user", content: "make an app" }], temperature: 0.5, maxTokens: 256, stream: true,
      capabilities: ["files", "terminal"], permissions: { fileRead: "allow", fileWrite: "allow", network: "allow", terminal: "allow" },
    }));
    const results = (provider.requests.at(-1)!.body.messages as { role: string; content: string }[]).filter((m) => m.role === "tool").map((m) => m.content);
    expect(results[2]).toContain("built-by-agent");
    expect(results[3]).toContain("console.log('built-by-agent')");
    const files = await api.json<{ name: string }[]>("GET", "/api/files");
    expect(files.map((f) => f.name)).toContain("app/main.js");
  });

  it("sends a workspace file to the chat as an attachment", async () => {
    const api = await browser();
    provider.replies.push(
      toolReply("write_file", { path: "out/report.zip", content: "PK fake zip" }),
      toolReply("send_file", { path: "out/report.zip" }),
      textReply("Here is your file."),
    );
    const events = await readEvents<{ type: string; file?: { name: string; size: number } }>(await api.request("POST", "/api/runs", {
      provider: { name: "Test", baseUrl: provider.url, apiKey: "sk-test" }, model: "model-a", system: "Be brief.",
      messages: [{ role: "user", content: "send me a zip" }], temperature: 0.5, maxTokens: 256, stream: true,
      capabilities: ["files"], permissions: { fileRead: "allow", fileWrite: "allow", network: "allow", terminal: "allow" },
    }));
    expect(events).toContainEqual({ type: "attachment", file: { name: "out/report.zip", size: 11 } });
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("only answers requests addressed to this computer", async () => {
    const status = (host: string) => new Promise<number>((resolve, reject) => {
      request(`${server.base}/api/session`, { method: "POST", headers: { host, "x-requested-with": "asynxchat" } }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      }).on("error", reject).end();
    });
    expect(await status("attacker.example")).toBe(403);
    expect(await status("localhost:3000")).toBe(200);
  });
});
