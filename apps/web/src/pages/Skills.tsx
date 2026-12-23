import { useQuery } from "@tanstack/react-query";
import { Blocks, Download, Pencil, Play, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import type { CommandEvent, Skill } from "../../../../packages/shared/src";
import { SKILL_PERMISSIONS, type SkillPermission } from "../../../../packages/shared/src/constants";
import { useI18n } from "@/i18n";
import { api, stream } from "@/lib/api";
import { downloadUrl } from "@/lib/format";
import { fadeUp, stagger } from "@/lib/motion";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Spinner, Switch, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";

interface Draft {
  id?: string; name: string; description: string; version: string; author: string; license: string;
  instructions: string; permissions: SkillPermission[]; files: [string, string][];
}
const blank = (): Draft => ({ name: "", description: "", version: "1.0.0", author: "", license: "", instructions: "", permissions: [], files: [] });
const toDraft = (value: Partial<Skill>): Draft => ({
  ...blank(),
  ...Object.fromEntries((["id", "name", "description", "version", "author", "license", "instructions", "permissions"] as const)
    .filter((key) => value[key] !== undefined).map((key) => [key, value[key]])),
  files: Object.entries(value.files ?? {}),
});

// eslint-disable-next-line no-control-regex
const stripAnsi = (value: string) => value.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

function SkillDialog({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: () => void }) {
  const { t, error } = useI18n();
  const [form, setForm] = useState(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const element = useRef<HTMLFormElement>(null);
  const patch = (values: Partial<Draft>) => setForm((f) => ({ ...f, ...values }));
  const save = async () => {
    if (!element.current!.reportValidity()) return;
    const { id, files, ...body } = form;
    try {
      await api(id ? `/api/skills/${id}` : "/api/skills", id ? "PUT" : "POST", { ...body, files: Object.fromEntries(files) });
      onSaved();
    } catch (e) {
      setFailure(error(e));
    }
  };
  return (
    <Dialog open onClose={onClose} size="xl" title={form.id ? t.skills.edit : t.skills.add} description={initial.id || !initial.name ? undefined : t.skills.review} footer={
      <>
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="primary" onClick={() => void save()}>{form.id ? t.common.save : t.skills.install}</Button>
      </>
    }>
      <form ref={element} className="space-y-4 pt-1" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label={t.skills.name}><Input required disabled={!!form.id} pattern="[a-z0-9][a-z0-9\-]{0,39}" value={form.name} onChange={(e) => patch({ name: e.target.value })} /></Field>
          <Field label={t.skills.version}><Input required maxLength={30} value={form.version} onChange={(e) => patch({ version: e.target.value })} /></Field>
        </div>
        <Field label={t.skills.description}><Input required maxLength={300} value={form.description} onChange={(e) => patch({ description: e.target.value })} /></Field>
        <Field label={t.skills.instructions}><Textarea required value={form.instructions} onChange={(e) => patch({ instructions: e.target.value })} /></Field>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">{t.skills.permissions}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {SKILL_PERMISSIONS.map((permission) => (
              <label key={permission} className="flex items-center gap-1.5 text-[13px]">
                <input type="checkbox" className="accent-[var(--accent)]" checked={form.permissions.includes(permission)} onChange={(e) => patch({
                  permissions: e.target.checked ? [...form.permissions, permission] : form.permissions.filter((p) => p !== permission),
                })} /> <code className="font-mono text-xs">{permission}</code>
              </label>
            ))}
          </div>
        </fieldset>
        {form.files.map(([name, content], index) => {
          const update = (next: [string, string]) => patch({ files: form.files.map((f, i) => (i === index ? next : f)) });
          return (
            <div key={index} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex gap-2">
                <Input required aria-label={t.skills.fileName} placeholder="hello.py" value={name} onChange={(e) => update([e.target.value, content])} />
                <IconButton icon={X} label={t.common.delete} size="lg" onClick={() => patch({ files: form.files.filter((_, i) => i !== index) })} />
              </div>
              <Textarea aria-label={t.skills.fileContent} spellCheck={false} className="font-mono !text-xs" value={content} onChange={(e) => update([name, e.target.value])} />
            </div>
          );
        })}
        <Button icon={Plus} onClick={() => patch({ files: [...form.files, ["", ""]] })}>{t.skills.addFile}</Button>
        {failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>}
      </form>
    </Dialog>
  );
}

export function Skills() {
  const { t, error } = useI18n();
  const { toast } = useToast();
  const query = useQuery({ queryKey: ["skills"], queryFn: () => api<Skill[]>("/api/skills") });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [run, setRun] = useState<{ id: string; output: string } | null>(null);
  const [search, setSearch] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await query.refetch();
    } catch (e) {
      toast({ title: error(e), kind: "error" });
    }
  };
  /** Importing only fills the form, so permissions and scripts can be reviewed before installing. */
  const load = async (file: File) => {
    try {
      const manifest = JSON.parse(await file.text()) as Partial<Skill>;
      delete manifest.id; // an imported file always creates a new skill
      setDraft(toDraft(manifest));
    } catch {
      toast({ title: t.errors.invalid_input, kind: "error" });
    }
  };
  const test = async (skill: Skill, file: string) => {
    setRun({ id: skill.id, output: "" });
    const append = (text: string) => setRun((r) => r && { ...r, output: (r.output + text).slice(-50_000) });
    try {
      await stream<CommandEvent>(`/api/skills/${skill.id}/test`, { file }, (e) => {
        if (e.type === "output") append(stripAnsi(e.chunk));
        else if (e.type === "error") append(`${error(e.code)}\n`);
        else if (e.type === "exit") append(`\n[${t.workspace.exit(String(e.exitCode ?? "-"))}]\n`);
      });
    } catch (e) {
      append(error(e));
    }
  };
  const visible = query.data?.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <>
      <PageHeader title={t.skills.title} actions={<>
        <Button icon={Upload} onClick={() => picker.current?.click()} aria-label={t.skills.import}><span className="hidden sm:inline">{t.skills.import}</span></Button>
        <input ref={picker} type="file" hidden accept=".json,application/json" onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void load(file);
        }} />
        <Button variant="primary" icon={Plus} onClick={() => setDraft(blank())}>{t.skills.add}</Button>
      </>} />
      <PageBody wide>
        <p className="mb-5 max-w-2xl text-[13px] text-muted">{t.skills.intro}</p>
        {query.isPending && <Spinner />}
        {query.error && <p className="text-danger">{error(query.error)}</p>}
        {Boolean(query.data?.length) && <div className="mb-5 max-w-xs"><Input icon={Search} aria-label={t.skills.search} placeholder={t.skills.search} value={search} onChange={(e) => setSearch(e.target.value)} /></div>}
        {visible?.length === 0 && <EmptyState icon={Blocks} title={t.skills.empty} />}
        <motion.ul variants={stagger(0.03)} initial="hidden" animate="show" key={visible?.length} className="grid gap-3 lg:grid-cols-2">
          {visible?.map((skill) => (
            <motion.li key={skill.id} variants={fadeUp} className="flex min-w-0 flex-col rounded-xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-active text-muted"><Blocks size={17} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[14px] font-semibold tracking-tight">{skill.name}</h2>
                  <p className="text-xs text-subtle">v{skill.version}{skill.author && ` · ${skill.author}`}</p>
                </div>
                <Switch label={`${t.skills.enabled}: ${skill.name}`} checked={skill.enabled}
                  onChange={(enabled) => void attempt(() => api(`/api/skills/${skill.id}`, "PATCH", { enabled }))} />
              </div>
              <p className="mt-3 flex-1 text-[13px] text-muted">{skill.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">{skill.permissions.map((p) => <Badge key={p}>{p}</Badge>)}</div>
              <p className="mt-2 truncate font-mono text-2xs text-subtle" title={skill.checksum}>SHA-256 {skill.checksum}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                {Object.keys(skill.files).filter((f) => /\.(py|sh|js|mjs)$/.test(f)).map((file) => (
                  <Button key={file} size="sm" icon={Play} disabled={!skill.permissions.includes("run_command")} onClick={() => void test(skill, file)}>{t.skills.test(file)}</Button>
                ))}
                <span className="flex-1" />
                <IconButton size="sm" icon={Pencil} label={t.common.edit} onClick={() => setDraft(toDraft(skill))} />
                <IconButton size="sm" icon={Download} label={t.skills.export} onClick={() => downloadUrl(`/api/skills/${skill.id}/export`, `${skill.name}.skill.json`)} />
                <IconButton size="sm" icon={Trash2} label={t.common.delete} onClick={() => setDeleting(skill)} />
              </div>
              {run?.id === skill.id && <pre className="skill-output m-0 mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-term p-3 font-mono text-xs text-term-fg" aria-live="polite">{run.output}</pre>}
            </motion.li>
          ))}
        </motion.ul>
      </PageBody>
      {draft && <SkillDialog initial={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); toast({ title: t.common.saved }); void query.refetch(); }} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} danger title={t.common.delete} description={t.skills.confirmDelete} confirmLabel={t.common.delete}
        onConfirm={() => { const id = deleting?.id; void attempt(() => api(`/api/skills/${id}`, "DELETE")); }} />
    </>
  );
}
