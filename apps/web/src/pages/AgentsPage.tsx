import { useCopy } from "@/lib/hooks";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, Bot, Check, Clock, Code, Copy, Users, Folder, Globe, MoreHorizontal, Pencil, Play, Plus, Terminal, Trash2, type LucideIcon } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Select, StatusDot, Switch, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { DropdownMenu } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import { RunCard } from "@/components/agents/RunCard";
import { useWorkspace } from "@/lib/workspace";
import { listModels, useSettings } from "@/lib/settings";
import { navigate, useRoute } from "@/lib/router";
import { iconFor } from "@/lib/icons";
import { timeAgo } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import type { Agent } from "@/lib/types";

export const TOOL_DEFS: { id: string; label: string; icon: LucideIcon; desc: string }[] = [
  { id: "search", label: "Web search", icon: Globe, desc: "Search and read web pages" },
  { id: "files", label: "File access", icon: Folder, desc: "Read, write and edit workspace files" },
  { id: "terminal", label: "Terminal", icon: Terminal, desc: "Run commands in the sandbox" },
  { id: "code", label: "Code interpreter", icon: Code, desc: "Run programs and test pages in the browser" },
];
const statusLabel = { idle: "Idle", running: "Running", error: "Error", paused: "Paused" };
const statusTone = { idle: "neutral", running: "accent", error: "danger", paused: "warning" } as const;

function AgentId({ id }: { id: string }) {
  const { copied, copy } = useCopy();
  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="font-mono text-xs">{id}</code>
      <IconButton icon={copied ? Check : Copy} label="Copy agent ID" size="sm" onClick={() => copy(id)} />
    </span>
  );
}

function AgentDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Agent }) {
  const { addAgent, updateAgent } = useWorkspace();
  const { settings } = useSettings();
  const { toast } = useToast();
  const models = listModels(settings.providers);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [model, setModel] = useState(initial?.model ?? settings.model);
  const [tools, setTools] = useState<string[]>(initial?.tools ?? ["files"]);
  const [asks, setAsks] = useState(initial?.asks !== false);
  const save = () => {
    if (!name.trim()) return;
    const data = { name: name.trim(), description, instructions, model, tools, asks };
    if (initial) updateAgent(initial.id, data);
    else navigate(`/agents/${addAgent(data)}`);
    toast({ title: initial ? "Agent updated" : "Agent created" });
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title={initial ? "Configure agent" : "New agent"} description="Define what the agent does and which tools it may use." size="lg" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={save}>{initial ? "Save changes" : "Create agent"}</Button></>}>
      <div className="space-y-4 pt-1">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Release manager" /></Field>
          <Field label="Model">
            <Select value={model} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
          </Field>
        </div>
        <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line summary" /></Field>
        <Field label="Instructions"><Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="How should this agent behave?" /></Field>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-muted">Tools</span>
          <div className="divide-y divide-border rounded-lg border border-border">
            {TOOL_DEFS.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-3 py-2.5">
                <t.icon size={15} className="text-muted" aria-hidden />
                <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{t.label}</div><div className="text-xs text-subtle">{t.desc}</div></div>
                <Switch label={t.label} checked={tools.includes(t.id)} onChange={(v) => setTools(v ? [...tools, t.id] : tools.filter((x) => x !== t.id))} />
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
          <Users size={15} className="text-muted" aria-hidden />
          <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">Work with other agents</div><div className="text-xs text-subtle">May ask your other agents for help. They use their own tools.</div></div>
          <Switch label="Work with other agents" checked={asks} onChange={setAsks} />
        </div>
      </div>
    </Dialog>
  );
}

function RunDialog({ agent, onClose }: { agent: Agent | null; onClose: () => void }) {
  const { startRun } = useWorkspace();
  const { toast } = useToast();
  const [task, setTask] = useState("");
  const go = () => {
    if (!agent || !task.trim()) return;
    startRun(agent.id, task.trim());
    toast({ title: "Run started", description: `${agent.name} is working on your task.`, kind: "info" });
    setTask("");
    onClose();
    navigate(`/agents/${agent.id}`);
  };
  return (
    <Dialog open={!!agent} onClose={onClose} title={`Run ${agent?.name ?? ""}`} description="Describe the task." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={Play} disabled={!task.trim()} onClick={go}>Start run</Button></>}>
      <div className="pt-1"><Field label="Task"><Textarea data-autofocus value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && go()} placeholder="e.g. Summarize open issues in the README and list risks" /></Field></div>
    </Dialog>
  );
}

function AgentDetail({ id }: { id: string }) {
  const { agents, runs, cancelRun, removeAgent } = useWorkspace();
  const [edit, setEdit] = useState(false);
  const [run, setRun] = useState<Agent | null>(null);
  const [del, setDel] = useState(false);
  const a = agents.find((x) => x.id === id);
  const mine = runs.filter((r) => r.agentId === id);
  const { settings } = useSettings();
  if (!a) return <><PageHeader title="Agent not found" /><EmptyState icon={Bot} title="This agent no longer exists" action={<Button onClick={() => navigate("/agents")}>Back to agents</Button>} /></>;
  const Icon = iconFor(a.icon);
  const model = listModels(settings.providers).find((m) => m.value === a.model);
  return (
    <>
      <PageHeader
        title={a.name}
        leading={<IconButton icon={ArrowLeft} label="All agents" onClick={() => navigate("/agents")} />}
        actions={<>
          <Button variant="primary" icon={Play} onClick={() => setRun(a)} disabled={a.status === "running"}>Run</Button>
          <DropdownMenu align="end" items={[{ label: "Configure", icon: Pencil, onSelect: () => setEdit(true) }, { type: "separator" }, { label: "Delete agent", icon: Trash2, danger: true, onSelect: () => setDel(true) }]}><IconButton icon={MoreHorizontal} label="Agent options" /></DropdownMenu>
        </>}
      />
      <PageBody>
        <div className="mb-8 grid gap-6 lg:grid-cols-[1fr_280px]">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text"><Icon size={20} strokeWidth={1.75} aria-hidden /></span>
            <div className="min-w-0">
              <div className="flex items-center gap-2"><StatusDot status={a.status} /><Badge tone={statusTone[a.status]}>{statusLabel[a.status]}</Badge></div>
              <p className="mt-2 text-[14px] text-muted">{a.description}</p>
              <p className="mt-3 whitespace-pre-wrap rounded-lg border border-border bg-surface-2 p-3 text-[13px] text-muted">{a.instructions || "No instructions."}</p>
            </div>
          </div>
          <dl className="space-y-3 rounded-xl border border-border bg-surface p-4 text-[13px]">
            <div><dt className="text-xs text-subtle">Agent ID</dt><dd className="mt-0.5"><AgentId id={a.id} /></dd></div>
            <div><dt className="text-xs text-subtle">Folder</dt><dd className="mt-0.5 break-all font-mono text-xs">agents/{a.id}/</dd></div>
            <div><dt className="text-xs text-subtle">Works with other agents</dt><dd className="mt-0.5">{a.asks === false ? "No" : "Yes"}</dd></div>
            <div><dt className="text-xs text-subtle">Model</dt><dd className="mt-0.5 font-medium">{model?.label ?? (a.model || "Default model")}</dd></div>
            <div><dt className="text-xs text-subtle">Tools</dt><dd className="mt-1 flex flex-wrap gap-1.5">{a.tools.length ? a.tools.map((t) => <Badge key={t}>{TOOL_DEFS.find((d) => d.id === t)?.label ?? t}</Badge>) : <span className="text-subtle">None</span>}</dd></div>
            <div><dt className="text-xs text-subtle">Last run</dt><dd className="mt-0.5">{a.lastRunAt ? timeAgo(a.lastRunAt) : "Never"}</dd></div>
          </dl>
        </div>
        <h2 className="mb-3 text-[14px] font-semibold">Execution history</h2>
        {mine.length ? (
          <div className="space-y-3">{mine.map((r, i) => <RunCard key={r.id} run={r} agent={a} onCancel={cancelRun} defaultOpen={i === 0} />)}</div>
        ) : (
          <EmptyState icon={Clock} title="No runs yet" description="Run the agent to see every step, tool call, and result here." action={<Button variant="primary" icon={Play} onClick={() => setRun(a)}>Run agent</Button>} />
        )}
      </PageBody>
      {edit && <AgentDialog open onClose={() => setEdit(false)} initial={a} />}
      <RunDialog agent={run} onClose={() => setRun(null)} />
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={() => (removeAgent(a.id), navigate("/agents"))} title="Delete agent?" description="Its configuration is removed. Past runs stay in the activity log." confirmLabel="Delete agent" danger />
    </>
  );
}

export function AgentsPage() {
  const route = useRoute();
  const { agents } = useWorkspace();
  const [create, setCreate] = useState(false);
  const [run, setRun] = useState<Agent | null>(null);
  const { runs } = useWorkspace();
  const counts = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, runs.filter((r) => r.agentId === a.id).length])), [agents, runs]);
  if (route.param) return <AgentDetail id={route.param} />;
  return (
    <>
      <PageHeader title="Agents" subtitle={`${agents.length} configured`} actions={<><Button icon={Clock} onClick={() => navigate("/activity")} className="hidden sm:inline-flex">Activity</Button><Button variant="primary" icon={Plus} onClick={() => setCreate(true)}>New agent</Button></>} />
      <PageBody wide>
        <p className="mb-6 max-w-2xl text-[13px] text-muted">Agents work through multi-step tasks with the tools you grant them. Every step is recorded in the activity log.</p>
        {agents.length === 0 ? (
          <EmptyState icon={Bot} title="No agents yet" description="Create an agent to automate multi-step work." action={<Button variant="primary" icon={Plus} onClick={() => setCreate(true)}>New agent</Button>} />
        ) : (
          <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {agents.map((a) => {
              const Icon = iconFor(a.icon);
              return (
                <motion.div key={a.id} variants={fadeUp} whileHover={{ y: -2 }} className="flex flex-col rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-border-strong">
                  <a href={`/agents/${a.id}`} className="flex flex-1 flex-col rounded-md">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text"><Icon size={17} strokeWidth={1.75} aria-hidden /></span>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[14px] font-semibold tracking-tight">{a.name}</h3>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-subtle"><StatusDot status={a.status} />{statusLabel[a.status]}</div>
                      </div>
                    </div>
                    <p className="mt-3 flex-1 text-[13px] text-muted">{a.description}</p>
                    <p className="mt-2 font-mono text-[11px] text-subtle">ID {a.id}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">{a.tools.map((t) => <Badge key={t}>{TOOL_DEFS.find((d) => d.id === t)?.label ?? t}</Badge>)}</div>
                  </a>
                  <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                    <span className="text-xs text-subtle">{counts[a.id]} run{counts[a.id] === 1 ? "" : "s"} · {a.lastRunAt ? timeAgo(a.lastRunAt) : "never run"}</span>
                    <Button size="sm" icon={Play} disabled={a.status === "running"} onClick={() => setRun(a)}>Run</Button>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </PageBody>
      {create && <AgentDialog open onClose={() => setCreate(false)} />}
      <RunDialog agent={run} onClose={() => setRun(null)} />
    </>
  );
}
