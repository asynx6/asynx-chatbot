import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bell, Check, ChevronDown, Cpu, Eye, EyeOff, Keyboard, KeyRound, Lock, Monitor, Moon, Palette, Plug, ScrollText, ShieldCheck, Sun, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Field, Input, Kbd, Select, Switch, Textarea } from "@/components/ui/Controls";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { listModels, useSettings } from "@/lib/settings";
import { McpSettings } from "@/components/settings-mcp";
import { testProvider } from "@/lib/engine";
import { navigate, useRoute, toPublic } from "@/lib/router";
import { useChat } from "@/lib/chat";
import { cn } from "@/utils/cn";
import { ease, spring } from "@/lib/motion";
import type { Permission, Provider, ThemePref } from "@/lib/types";

const SECTIONS: { id: string; label: string; icon: LucideIcon; desc: string }[] = [
  { id: "appearance", label: "Appearance", icon: Palette, desc: "Theme and display" },
  { id: "models", label: "Models and providers", icon: Cpu, desc: "Connect model providers" },
  { id: "api", label: "API configuration", icon: KeyRound, desc: "Generation parameters" },
  { id: "prompts", label: "System prompts", icon: ScrollText, desc: "Default instructions" },
  { id: "personalization", label: "Personalization", icon: UserRound, desc: "About you and your style" },
  { id: "tools", label: "Tools", icon: Wrench, desc: "Enable or disable tools" },
  { id: "mcp", label: "MCP servers", icon: Plug, desc: "Connect more tools" },
  { id: "permissions", label: "Permissions", icon: ShieldCheck, desc: "What tools may access" },
  { id: "security", label: "Security", icon: Lock, desc: "Data and confirmations" },
  { id: "notifications", label: "Notifications", icon: Bell, desc: "In-app alerts" },
  { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard, desc: "Move faster" },
];

function Group({ title, description, children }: { title?: string; description?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      {title && <h3 className="text-[13px] font-semibold">{title}</h3>}
      {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      <div className={cn("divide-y divide-border rounded-xl border border-border bg-surface", title && "mt-3")}>{children}</div>
    </section>
  );
}
function Row({ label, description, children, stack }: { label: string; description?: string; children: ReactNode; stack?: boolean }) {
  return (
    <div className={cn("flex gap-4 px-4 py-3.5", stack ? "flex-col" : "items-center justify-between")}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{label}</div>
        {description && <div className="mt-0.5 text-xs text-muted">{description}</div>}
      </div>
      <div className={cn("shrink-0", stack && "w-full")}>{children}</div>
    </div>
  );
}

function ThemeCard({ id, label, icon: Icon, active, onPick }: { id: ThemePref; label: string; icon: LucideIcon; active: boolean; onPick: () => void }) {
  const light = (
    <div className="flex h-full" style={{ background: "#f6f6f3" }}>
      <div className="w-1/4" style={{ background: "#efefeb" }} />
      <div className="flex-1 space-y-1.5 p-2"><div className="h-1.5 w-2/3 rounded" style={{ background: "#d4d4cd" }} /><div className="h-1.5 w-1/2 rounded" style={{ background: "#e5e5e0" }} /><div className="mt-2 h-4 rounded" style={{ background: "#fff", border: "1px solid #e5e5e0" }} /></div>
    </div>
  );
  const dark = (
    <div className="flex h-full" style={{ background: "#151517" }}>
      <div className="w-1/4" style={{ background: "#111113" }} />
      <div className="flex-1 space-y-1.5 p-2"><div className="h-1.5 w-2/3 rounded" style={{ background: "#3a3a41" }} /><div className="h-1.5 w-1/2 rounded" style={{ background: "#2b2b30" }} /><div className="mt-2 h-4 rounded" style={{ background: "#1b1b1e", border: "1px solid #2b2b30" }} /></div>
    </div>
  );
  return (
    <button onClick={onPick} aria-pressed={active} className={cn("group relative overflow-hidden rounded-xl border bg-surface text-left transition-[border-color,box-shadow]", active ? "border-accent shadow-[var(--ring)]" : "border-border hover:border-border-strong")}>
      <div className="h-[72px] overflow-hidden border-b border-border">
        {id === "light" ? light : id === "dark" ? dark : <div className="relative h-full"><div className="absolute inset-0">{light}</div><div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{dark}</div></div>}
      </div>
      <div className="flex items-center gap-2 px-3 py-2.5 text-[13px] font-medium"><Icon size={14} className="text-muted" aria-hidden />{label}{active && <Check size={14} className="ml-auto text-accent" aria-hidden />}</div>
    </button>
  );
}

function ProviderRow({ p }: { p: Provider }) {
  const { updateProvider } = useSettings();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  const ready = !!p.apiKey || /localhost|127\.0\.0\.1/.test(p.baseUrl);
  const test = async () => {
    setTesting(true);
    const r = await testProvider(p.baseUrl, p.apiKey);
    setTesting(false);
    toast({ title: r.ok ? "Connection successful" : "Connection failed", description: r.message, kind: r.ok ? "success" : "error" });
  };
  return (
    <div>
      <div className="flex items-center gap-3 px-4 py-3.5">
        <button onClick={() => !p.builtin && setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open} disabled={p.builtin}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-active text-muted"><Cpu size={16} aria-hidden /></span>
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-[13px] font-medium">{p.name}{p.builtin ? <Badge tone="accent">Built-in</Badge> : p.enabled ? (ready ? <Badge tone="success">Connected</Badge> : <Badge tone="warning">Needs key</Badge>) : <Badge>Off</Badge>}</span>
            <span className="mt-0.5 block truncate text-xs text-muted">{p.hint}</span>
          </span>
          {!p.builtin && <motion.span animate={{ rotate: open ? 180 : 0 }} className="ml-auto text-subtle"><ChevronDown size={15} aria-hidden /></motion.span>}
        </button>
        <Switch label={`Enable ${p.name}`} checked={p.enabled} disabled={p.builtin} onChange={(v) => updateProvider(p.id, { enabled: v })} />
      </div>
      <AnimatePresence initial={false}>
        {open && !p.builtin && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: ease.out }} className="overflow-hidden">
            <div className="space-y-4 border-t border-border bg-surface-2 px-4 py-4">
              <Field label="Base URL" hint="OpenAI-compatible endpoint ending in /v1"><Input value={p.baseUrl} onChange={(e) => updateProvider(p.id, { baseUrl: e.target.value })} placeholder="https://api.example.com/v1" /></Field>
              <Field label="API key" hint="Stored encrypted on your Autonix server and only sent to the endpoint above.">
                <Input type={show ? "text" : "password"} autoComplete="off" value={p.apiKey} onChange={(e) => updateProvider(p.id, { apiKey: e.target.value })} placeholder="sk-…" right={<button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide key" : "Show key"} className="rounded p-1.5 text-subtle hover:text-fg">{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>} />
              </Field>
              <Field label="Models" hint="Comma-separated model IDs shown in the composer."><Input value={p.models} onChange={(e) => updateProvider(p.id, { models: e.target.value })} placeholder="model-a, model-b" /></Field>
              <div className="flex items-center gap-2">
                <Button onClick={test} loading={testing} disabled={!p.baseUrl}>Test connection</Button>
                <span className="text-xs text-subtle">Requests are made by the Autonix server.</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const PROMPT_PRESETS = [
  { label: "Concise", text: "You are Autonix. Answer in as few words as possible without losing accuracy. Use lists for multiple items." },
  { label: "Engineer", text: "You are Autonix, a senior software engineer. Prefer working code over prose, name trade-offs, and mention edge cases briefly." },
  { label: "Researcher", text: "You are Autonix, a careful research assistant. Separate facts from inference, cite sources when available, and flag uncertainty." },
];

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["Ctrl", "K"], label: "Search conversations" },
  { keys: ["Ctrl", "Shift", "O"], label: "New chat" },
  { keys: ["Ctrl", "B"], label: "Toggle sidebar" },
  { keys: ["Enter"], label: "Send message" },
  { keys: ["Shift", "Enter"], label: "New line in composer" },
  { keys: ["Ctrl", "Enter"], label: "Save edited message and retry" },
  { keys: ["Esc"], label: "Close menus, dialogs, and the drawer" },
  { keys: ["Up", "Down"], label: "Terminal command history" },
  { keys: ["Tab"], label: "Terminal file name completion" },
  { keys: ["Ctrl", "L"], label: "Clear terminal" },
];

function Content({ id }: { id: string }) {
  const { settings, update, setTheme, reset } = useSettings();
  const chat = useChat();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState<"chats" | "all" | null>(null);
  const models = listModels(settings.providers);
  const perm = (k: keyof typeof settings.permissions, label: string, description: string) => (
    <Row key={k} label={label} description={description}>
      <Select className="w-32" aria-label={label} value={settings.permissions[k]} onChange={(e) => update({ permissions: { ...settings.permissions, [k]: e.target.value as Permission } })}>
        <option value="allow">Allow</option><option value="ask">Ask first</option><option value="deny">Deny</option>
      </Select>
    </Row>
  );
  switch (id) {
    case "appearance":
      return (
        <>
          <Group title="Theme" description="Choose how Autonix looks. System follows your device setting.">
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
              <ThemeCard id="light" label="Light" icon={Sun} active={settings.theme === "light"} onPick={() => setTheme("light")} />
              <ThemeCard id="dark" label="Dark" icon={Moon} active={settings.theme === "dark"} onPick={() => setTheme("dark")} />
              <ThemeCard id="system" label="System" icon={Monitor} active={settings.theme === "system"} onPick={() => setTheme("system")} />
            </div>
          </Group>
          <Group title="Layout">
            <Row label="Collapse sidebar" description="Show only icons in the sidebar on desktop."><Switch label="Collapse sidebar" checked={settings.sidebarCollapsed} onChange={(v) => update({ sidebarCollapsed: v })} /></Row>
          </Group>
        </>
      );
    case "models":
      return (
        <>
          <Group title="Default model" description="Used for new messages. You can also switch from the composer.">
            <Row label="Model" description="Only enabled providers are listed."><Select className="w-56 max-w-full" aria-label="Default model" value={settings.model} onChange={(e) => update({ model: e.target.value })}>{models.map((m) => <option key={m.value} value={m.value}>{m.label} ({m.provider.name})</option>)}</Select></Row>
            <Row label="Fast research model" description="Optional. Used only to extract passages during research; planning, writing and checking keep the default model."><Select className="w-56 max-w-full" aria-label="Fast research model" value={settings.researchFastModel ?? ""} onChange={(e) => update({ researchFastModel: e.target.value })}><option value="">Same as default</option>{models.map((m) => <option key={m.value} value={m.value}>{m.label} ({m.provider.name})</option>)}</Select></Row>
          </Group>
          <Group title="Providers" description="Connect any OpenAI-compatible API. Chat uses the provider of the selected model.">
            {settings.providers.map((p) => <ProviderRow key={p.id} p={p} />)}
          </Group>
        </>
      );
    case "api":
      return (
        <Group title="Generation" description="Applied to requests sent to connected providers.">
          <Row label="Temperature" description="Lower is more focused, higher is more creative."><div className="flex w-52 max-w-full items-center gap-3"><input type="range" min={0} max={2} step={0.1} value={settings.temperature} onChange={(e) => update({ temperature: +e.target.value })} aria-label="Temperature" className="h-1 flex-1 cursor-pointer accent-accent" /><span className="w-8 text-right font-mono text-xs text-muted">{settings.temperature.toFixed(1)}</span></div></Row>
          <Row label="Max output tokens" description="Upper limit for each response."><Input type="number" min={64} max={32000} step={64} className="w-28" aria-label="Max tokens" value={settings.maxTokens} onChange={(e) => update({ maxTokens: Math.max(64, +e.target.value || 64) })} /></Row>
          <Row label="Stream responses" description="Show text as it is generated."><Switch label="Stream responses" checked={settings.stream} onChange={(v) => update({ stream: v })} /></Row>
        </Group>
      );
    case "prompts":
      return (
        <Group title="System prompt" description="Sent at the start of every conversation with a connected provider.">
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-xs text-muted">Presets</span>{PROMPT_PRESETS.map((p) => <button key={p.label} onClick={() => update({ systemPrompt: p.text })} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted transition-colors hover:bg-hover hover:text-fg">{p.label}</button>)}</div>
            <Textarea className="min-h-[200px] font-mono text-[13px]" aria-label="System prompt" value={settings.systemPrompt} onChange={(e) => update({ systemPrompt: e.target.value })} />
            <div className="flex items-center justify-between text-xs text-subtle"><span>{settings.systemPrompt.length} characters</span><span>Saved automatically</span></div>
          </div>
        </Group>
      );
    case "personalization":
      return (
        <>
          <Group title="About you">
            <Row label="Display name" description="Used in greetings and the sidebar."><Input className="w-56 max-w-full" aria-label="Display name" value={settings.displayName} onChange={(e) => update({ displayName: e.target.value })} /></Row>
            <Row stack label="What should the assistant know about you?" description="Included in the system prompt."><Textarea aria-label="About you" value={settings.about} onChange={(e) => update({ about: e.target.value })} placeholder="Role, preferences, tools you use…" /></Row>
          </Group>
          <Group title="Responses">
            <Row label="Response style"><Select className="w-40" aria-label="Response style" value={settings.responseStyle} onChange={(e) => update({ responseStyle: e.target.value as typeof settings.responseStyle })}><option value="concise">Concise</option><option value="balanced">Balanced</option><option value="detailed">Detailed</option></Select></Row>
            <Row label="Send with Enter" description="Turn off to send with Ctrl+Enter."><Switch label="Send with Enter" checked={settings.sendWithEnter} onChange={(v) => update({ sendWithEnter: v })} /></Row>
          </Group>
        </>
      );
    case "tools":
      return (
        <Group title="Tools" description="Disable a tool to remove it everywhere.">
          {([["webSearch", "Web search", "Search the web from chat and research"], ["codeExec", "Code interpreter", "Run short programs in the sandbox"], ["fileAccess", "File access", "Read and write workspace files"], ["terminal", "Terminal", "Use the sandboxed terminal"], ["subagents", "Subagents", "Let the AI split big tasks among helpers that work in parallel. Uses more of your model quota"]] as const).map(([k, l, d]) => (
            <Row key={k} label={l} description={d}><Switch label={l} checked={settings.tools[k]} onChange={(v) => update({ tools: { ...settings.tools, [k]: v } })} /></Row>
          ))}
        </Group>
      );
    case "mcp":
      return <McpSettings />;
    case "permissions":
      return (
        <Group title="Permissions" description="Control what tools may do without asking.">
          {perm("fileRead", "Read files", "Open and read workspace files")}
          {perm("fileWrite", "Write files", "Create, edit, and delete files (enforced in the terminal)")}
          {perm("network", "Network access", "Make outbound requests for agents")}
          {perm("terminal", "Run commands", "Allow the terminal to execute commands")}
        </Group>
      );
    case "security":
      return (
        <>
          <Group title="Safety">
            <Row label="Confirm before deleting" description="Ask before removing conversations."><Switch label="Confirm before deleting" checked={settings.security.confirmDelete} onChange={(v) => update({ security: { ...settings.security, confirmDelete: v } })} /></Row>
          </Group>
          <Group title="Data" description="Conversations, files, and API keys are stored on your Autonix server, in a private account for this browser. Keys are only sent to the provider endpoints you configure.">
            <Row label="Clear conversations" description="Remove every conversation from this device."><Button variant="danger" onClick={() => setConfirm("chats")}>Clear conversations</Button></Row>
            <Row label="Reset settings" description="Restore defaults, including providers and API keys."><Button variant="danger" onClick={() => setConfirm("all")}>Reset settings</Button></Row>
          </Group>
          <ConfirmDialog open={confirm === "chats"} onClose={() => setConfirm(null)} onConfirm={() => (chat.clearAll(), navigate("/"), toast({ title: "Conversations cleared" }))} title="Clear all conversations?" description="This cannot be undone." confirmLabel="Clear" danger />
          <ConfirmDialog open={confirm === "all"} onClose={() => setConfirm(null)} onConfirm={() => (reset(), toast({ title: "Settings reset" }))} title="Reset all settings?" description="Provider configuration and API keys will be removed." confirmLabel="Reset" danger />
        </>
      );
    case "notifications":
      return (
        <Group title="In-app notifications" description="Shown as toasts while you use Autonix.">
          {([["onComplete", "Response ready", "When a reply finishes in another conversation"], ["onError", "Errors", "When a generation fails"], ["agentRuns", "Agent runs", "When an agent run finishes"]] as const).map(([k, l, d]) => (
            <Row key={k} label={l} description={d}><Switch label={l} checked={settings.notifications[k]} onChange={(v) => update({ notifications: { ...settings.notifications, [k]: v } })} /></Row>
          ))}
        </Group>
      );
    default:
      return (
        <Group title="Keyboard shortcuts" description="On macOS, use Cmd in place of Ctrl.">
          {SHORTCUTS.map((s) => (
            <Row key={s.label} label={s.label}><span className="flex items-center gap-1">{s.keys.map((k, i) => <span key={k} className="flex items-center gap-1">{i > 0 && <span className="text-xs text-subtle">+</span>}<Kbd>{k}</Kbd></span>)}</span></Row>
          ))}
        </Group>
      );
  }
}

export function SettingsPage() {
  const route = useRoute();
  const id = SECTIONS.some((s) => s.id === route.param) ? route.param! : "appearance";
  const current = SECTIONS.find((s) => s.id === id)!;
  return (
    <>
      <PageHeader title="Settings" subtitle={current.label} />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label="Settings sections" className="shrink-0 border-b border-border md:w-60 md:overflow-y-auto md:border-b-0 md:border-r md:p-3">
          <ul className="scroll-hide flex gap-1 overflow-x-auto p-2 md:flex-col md:overflow-visible md:p-0">
            {SECTIONS.map((s) => {
              const active = s.id === id;
              return (
                <li key={s.id} className="shrink-0">
                  <a href={toPublic(`/settings/${s.id}`)} aria-current={active ? "page" : undefined} className={cn("relative flex h-8 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition-colors", active ? "text-fg" : "text-muted hover:bg-hover hover:text-fg")}>
                    {active && <motion.span layoutId="settings-nav" transition={spring} className="absolute inset-0 rounded-md bg-active" />}
                    <s.icon size={15} strokeWidth={1.75} className={cn("relative", active && "text-accent-text")} aria-hidden />
                    <span className="relative">{s.label}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
            <div className="mb-6"><h2 className="text-lg font-semibold tracking-tight">{current.label}</h2><p className="mt-0.5 text-[13px] text-muted">{current.desc}</p></div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <Content id={id} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </>
  );
}
