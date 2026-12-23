import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bot, Clock, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Agent, AgentRun, Conversation } from "../../../../packages/shared/src";
import { AGENT_TOOLS, type AgentTool } from "../../../../packages/shared/src/constants";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useModelChoice } from "@/lib/model";
import { fadeUp, stagger } from "@/lib/motion";
import { startRun } from "@/lib/runs";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Select, Spinner, StatusDot, Switch, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";

const RUN_DOT = { complete: "done", streaming: "running", interrupted: "cancelled", error: "error" } as const;

function AgentDialog({ initial, onClose, onSave }: { initial?: Agent; onClose: () => void; onSave: (value: object) => Promise<boolean> }) {
  const { t } = useI18n();
  const { providers } = useModelChoice();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [providerId, setProviderId] = useState(initial?.providerId ?? "");
  const [model, setModel] = useState(initial?.model ?? "");
  const [tools, setTools] = useState<AgentTool[]>(initial?.tools ?? ["files"]);
  const save = async () => {
    if (name.trim() && await onSave({ name, description, instructions, providerId: providerId || null, model, tools })) onClose();
  };
  return (
    <Dialog open onClose={onClose} size="lg" title={initial ? t.agents.edit : t.agents.add} footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>{t.common.save}</Button>
      </>
    }>
      <div className="space-y-4 pt-1">
        <Field label={t.agents.name}><Input data-autofocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t.agents.description}><Input maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={t.agents.instructions}><Textarea maxLength={8000} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.chat.provider}>
            <Select value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              <option value="">{t.agents.currentModel}</option>
              {providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label={t.chat.model}><Input value={model} disabled={!providerId} placeholder={providers.data?.find((p) => p.id === providerId)?.defaultModel} onChange={(e) => setModel(e.target.value)} /></Field>
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-muted">{t.agents.tools}</span>
          <div className="divide-y divide-border rounded-lg border border-border">
            {AGENT_TOOLS.map((tool) => (
              <div key={tool} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">{t.agents.toolNames[tool]}</div>
                  <div className="text-xs text-subtle">{t.agents.toolHints[tool]}</div>
                </div>
                <Switch label={t.agents.toolNames[tool]} checked={tools.includes(tool)} onChange={(on) => setTools(on ? [...tools, tool] : tools.filter((x) => x !== tool))} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function RunDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const choice = useModelChoice();
  const [task, setTask] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const provider = choice.providers.data?.find((p) => p.id === agent.providerId) ?? choice.provider;
  const model = agent.providerId && provider?.id === agent.providerId ? agent.model || provider.defaultModel : choice.model;

  const go = async () => {
    if (!task.trim() || !provider || !model || busy) return;
    setBusy(true);
    try {
      const conversation = await api<Conversation>("/api/conversations", "POST", { agentId: agent.id });
      // Writes and commands always start by asking for approval.
      void startRun(conversation.id, { providerId: provider.id, model, mode: "agent", policy: "ask", content: task.trim() })
        .then(() => queryClient.invalidateQueries({ queryKey: ["agent-runs"] }));
      await navigate(`/c/${conversation.id}`);
    } catch (e) {
      setFailure(error(e));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t.agents.runTitle(agent.name)} description={provider && model ? `${provider.name} · ${model}` : t.chat.needProvider} footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" icon={Play} loading={busy} disabled={!task.trim() || !provider || !model} onClick={() => void go()}>{t.agents.start}</Button>
      </>
    }>
      <div className="space-y-2 pt-1">
        <Field label={t.agents.task}>
          <Textarea data-autofocus value={task} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void go(); }} />
        </Field>
        {failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>}
      </div>
    </Dialog>
  );
}

export function Agents() {
  const { id } = useParams();
  const { t, error, language } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const agents = useQuery({ queryKey: ["agents"], queryFn: () => api<Agent[]>("/api/agents") });
  const runs = useQuery({ queryKey: ["agent-runs"], queryFn: () => api<AgentRun[]>("/api/agent-runs"), staleTime: 0 });
  const [dialog, setDialog] = useState<"new" | "edit" | "delete" | null>(null);
  const [running, setRunning] = useState<Agent | null>(null);
  const agent = agents.data?.find((a) => a.id === id);
  const of = (agentId: string) => runs.data?.filter((r) => r.agentId === agentId) ?? [];

  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await agents.refetch();
      return true;
    } catch (e) {
      toast({ title: error(e), kind: "error" });
      return false;
    }
  };
  const toolBadges = (a: Agent) => a.tools.map((tool) => <Badge key={tool}>{t.agents.toolNames[tool]}</Badge>);

  if (id) {
    if (!agent) return <><PageHeader title={t.nav.agents} /><PageBody>{agents.isPending ? <Spinner /> : <EmptyState icon={Bot} title={t.errors.not_found} />}</PageBody></>;
    return (
      <>
        <PageHeader title={agent.name} leading={<IconButton icon={ArrowLeft} label={t.nav.agents} onClick={() => void navigate("/agents")} />}
          actions={<>
            <Button variant="primary" icon={Play} onClick={() => setRunning(agent)}>{t.agents.run}</Button>
            <IconButton icon={Pencil} label={t.common.edit} onClick={() => setDialog("edit")} />
            <IconButton icon={Trash2} label={t.common.delete} onClick={() => setDialog("delete")} />
          </>} />
        <PageBody>
          <p className="text-[14px] text-muted">{agent.description}</p>
          {agent.instructions && <p className="mt-3 whitespace-pre-wrap rounded-lg border border-border bg-surface-2 p-3 text-[13px] text-muted">{agent.instructions}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">{toolBadges(agent)}</div>
          <h2 className="mb-2 mt-8 text-[13px] font-semibold">{t.agents.history}</h2>
          {of(agent.id).length === 0 ? <EmptyState icon={Clock} title={t.agents.noRuns} className="py-10" /> : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
              {of(agent.id).map((r) => (
                <li key={r.id}>
                  <Link to={`/c/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <StatusDot status={RUN_DOT[r.status ?? "interrupted"]} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{r.title || t.nav.untitled}</span>
                    <span className="text-xs text-muted">{t.agents.status[r.status ?? "interrupted"]}</span>
                    <span className="text-xs text-subtle max-sm:hidden">{timeAgo(r.updatedAt, language)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PageBody>
        {dialog === "edit" && <AgentDialog initial={agent} onClose={() => setDialog(null)} onSave={(value) => attempt(() => api(`/api/agents/${agent.id}`, "PUT", value))} />}
        {running && <RunDialog agent={running} onClose={() => setRunning(null)} />}
        <ConfirmDialog open={dialog === "delete"} onClose={() => setDialog(null)} danger title={t.common.delete} description={t.agents.confirmDelete} confirmLabel={t.common.delete}
          onConfirm={() => void attempt(async () => { await api(`/api/agents/${agent.id}`, "DELETE"); await navigate("/agents"); })} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t.nav.agents} actions={<Button variant="primary" icon={Plus} onClick={() => setDialog("new")}>{t.agents.add}</Button>} />
      <PageBody wide>
        <p className="mb-5 max-w-2xl text-[13px] text-muted">{t.agents.intro}</p>
        {agents.isPending && <Spinner />}
        {agents.error && <p className="text-danger">{error(agents.error)}</p>}
        {agents.data?.length === 0 && <EmptyState icon={Bot} title={t.agents.empty} />}
        <motion.div variants={stagger(0.04)} initial="hidden" animate="show" key={agents.data?.length} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {agents.data?.map((a) => (
            <motion.div key={a.id} variants={fadeUp} className="flex flex-col rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-border-strong">
              <Link to={`/agents/${a.id}`} aria-label={a.name} className="flex flex-1 flex-col rounded-md">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent-text"><Bot size={17} aria-hidden /></span>
                <h2 className="mt-3 text-[14px] font-semibold tracking-tight">{a.name}</h2>
                <p className="mt-1 flex-1 text-[13px] text-muted">{a.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">{toolBadges(a)}</div>
              </Link>
              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-subtle">{t.agents.runs(of(a.id).length)}</span>
                <Button size="sm" icon={Play} onClick={() => setRunning(a)}>{t.agents.run}</Button>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </PageBody>
      {dialog === "new" && <AgentDialog onClose={() => setDialog(null)} onSave={(value) => attempt(() => api("/api/agents", "POST", value))} />}
      {running && <RunDialog agent={running} onClose={() => setRunning(null)} />}
    </>
  );
}
