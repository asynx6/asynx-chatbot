import { useState } from "react";
import { Plug, Plus, Trash2 } from "lucide-react";
import { Badge, Field, Input, Segmented, Switch, Textarea } from "@/components/ui/Controls";
import { Button, IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useSettings } from "@/lib/settings";
import { api, server } from "@/lib/api";
import { uid } from "@/lib/workspace";
import type { McpServer } from "@/lib/types";

const BLANK = { url: "", headers: "", command: "", args: "", env: "", autoApprove: false, enabled: true };

const PRESETS: (Partial<McpServer> & { name: string; type: McpServer["type"] })[] = [
  { name: "Context7", type: "http", url: "https://mcp.context7.com/mcp" },
  { name: "Playwright", type: "stdio", command: "npx", args: "-y\n@playwright/mcp@latest" },
  { name: "Memory", type: "stdio", command: "npx", args: "-y\n@modelcontextprotocol/server-memory" },
  { name: "Thinking", type: "stdio", command: "npx", args: "-y\n@modelcontextprotocol/server-sequential-thinking" },
];

export function McpSettings() {
  const { settings, update } = useSettings();
  const { toast } = useToast();
  const [testing, setTesting] = useState<string | null>(null);
  const [found, setFound] = useState<Record<string, string[]>>({});
  const [removing, setRemoving] = useState<McpServer | null>(null);
  const servers = settings.mcpServers;

  const patch = (id: string, p: Partial<McpServer>) => update({ mcpServers: servers.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const add = (preset: Partial<McpServer> = {}) => update({ mcpServers: [...servers, { ...BLANK, name: "", type: "http", ...preset, id: uid("mcp") }] });

  const test = async (s: McpServer) => {
    setTesting(s.id);
    const result = await api<{ ok: boolean; message: string; tools: string[] }>("/api/mcp/test", "POST", s).catch(() => ({ ok: false, message: "Could not reach the AsynxChat server", tools: [] as string[] }));
    setTesting(null);
    setFound((f) => ({ ...f, [s.id]: result.tools }));
    toast({ title: result.ok ? "Connected" : "Connection failed", description: result.message, kind: result.ok ? "success" : "error" });
  };

  return (
    <>
      <p className="mb-4 text-[13px] text-muted">
        MCP servers give the assistant more tools. It asks before using one unless you allow it below.{" "}
        {!server.stdioMcp && "This server only accepts URL servers; start it with `npm run start:local` to also run command servers."}
      </p>
      <div className="mb-6 flex flex-wrap gap-2">
        <Button variant="primary" icon={Plus} onClick={() => add()}>Add server</Button>
        {PRESETS.filter((p) => (server.stdioMcp || p.type === "http") && !servers.some((s) => s.name === p.name)).map((p) => (
          <Button key={p.name} icon={Plug} onClick={() => add(p)}>{p.name}</Button>
        ))}
      </div>
      {servers.map((s) => (
        <section key={s.id} data-mcp={s.name} className="mb-4 space-y-4 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1"><Input aria-label="Server name" placeholder="Name" value={s.name} onChange={(e) => patch(s.id, { name: e.target.value })} /></div>
            <Switch label={`Enable ${s.name || "server"}`} checked={s.enabled} onChange={(enabled) => patch(s.id, { enabled })} />
            <IconButton icon={Trash2} label="Remove server" onClick={() => setRemoving(s)} />
          </div>
          <Segmented value={s.type} onChange={(type) => patch(s.id, { type })} options={[{ value: "http", label: "URL" }, { value: "stdio", label: "Command" }]} />
          {s.type === "http" ? (
            <>
              <Field label="URL" hint="Streamable HTTP, or SSE when it ends in /sse"><Input value={s.url} onChange={(e) => patch(s.id, { url: e.target.value })} placeholder="https://example.com/mcp" /></Field>
              <Field label="Headers" hint="One per line, for example: Authorization: Bearer …"><Textarea rows={2} value={s.headers} onChange={(e) => patch(s.id, { headers: e.target.value })} /></Field>
            </>
          ) : (
            <>
              <Field label="Command" hint="Runs on the computer that runs AsynxChat, outside the sandbox."><Input value={s.command} onChange={(e) => patch(s.id, { command: e.target.value })} placeholder="npx" /></Field>
              <Field label="Arguments" hint="One per line"><Textarea rows={3} value={s.args} onChange={(e) => patch(s.id, { args: e.target.value })} /></Field>
              <Field label="Environment variables" hint="One per line: NAME=value"><Textarea rows={2} value={s.env} onChange={(e) => patch(s.id, { env: e.target.value })} /></Field>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button onClick={() => void test(s)} loading={testing === s.id} disabled={!s.name}>Test connection</Button>
            <span className="flex items-center gap-2 text-xs text-muted">Use tools without asking <Switch label={`Use ${s.name || "server"} without asking`} checked={s.autoApprove} onChange={(autoApprove) => patch(s.id, { autoApprove })} /></span>
          </div>
          {found[s.id]?.length ? <div className="flex flex-wrap gap-1.5">{found[s.id]!.map((t) => <Badge key={t}>{t}</Badge>)}</div> : null}
        </section>
      ))}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => update({ mcpServers: servers.filter((s) => s.id !== removing?.id) })} title={`Remove ${removing?.name || "this server"}?`} description="Its settings are deleted." confirmLabel="Remove" danger />
    </>
  );
}
