import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { CommandEvent, Skill } from "../../../../packages/shared/src";
import { SKILL_PERMISSIONS, type SkillPermission } from "../../../../packages/shared/src/constants";
import { useI18n } from "../i18n";
import { api, stream } from "../lib/api";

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

export function Skills() {
  const { t, error } = useI18n();
  const query = useQuery({ queryKey: ["skills"], queryFn: () => api<Skill[]>("/api/skills") });
  const [form, setForm] = useState<Draft>(blank);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [run, setRun] = useState<{ id: string; output: string } | null>(null);
  const [search, setSearch] = useState("");

  const attempt = async (action: () => Promise<unknown>, success: string = t.common.saved) => {
    setStatus(null);
    try {
      await action();
      await query.refetch();
      if (success) setStatus({ ok: true, text: success });
    } catch (e) {
      setStatus({ ok: false, text: error(e) });
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { id, files, ...body } = form;
    void attempt(async () => {
      await api(id ? `/api/skills/${id}` : "/api/skills", id ? "PUT" : "POST", { ...body, files: Object.fromEntries(files) });
      setForm(blank());
    });
  };
  /** Importing only fills the form, so permissions and scripts can be reviewed before installing. */
  const load = async (file: File) => {
    try {
      const manifest = JSON.parse(await file.text()) as Partial<Skill>;
      delete manifest.id; // an imported file always creates a new skill
      setForm(toDraft(manifest));
      setStatus({ ok: true, text: t.skills.review });
    } catch {
      setStatus({ ok: false, text: t.errors.invalid_input });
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
  const patch = (values: Partial<Draft>) => setForm((f) => ({ ...f, ...values }));
  const visible = query.data?.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="page">
      <h1>{t.skills.title}</h1>
      <p className="muted">{t.skills.intro}</p>
      {status && <p className={status.ok ? "success" : "error"} role="status">{status.text}</p>}
      {query.isPending && <p className="muted">{t.common.loading}</p>}
      {query.error && <p className="error">{error(query.error)}</p>}
      {query.data?.length === 0 && <p className="muted">{t.skills.empty}</p>}
      {!!query.data?.length && <input type="search" aria-label={t.skills.search} placeholder={t.skills.search} value={search} onChange={(e) => setSearch(e.target.value)} />}
      <ul className="list">
        {visible?.map((skill) => (
          <li key={skill.id} className="card">
            <div className="row spread">
              <strong>{skill.name} <span className="muted">{skill.version}</span></strong>
              <label className="check"><input type="checkbox" checked={skill.enabled} onChange={(e) =>
                void attempt(() => api(`/api/skills/${skill.id}`, "PATCH", { enabled: e.target.checked }))} /> {t.skills.enabled}</label>
            </div>
            <span>{skill.description}</span>
            <span className="muted">{t.skills.permissions}: {skill.permissions.join(", ") || "-"}</span>
            <span className="muted truncate">SHA-256 {skill.checksum}</span>
            <div className="row">
              {Object.keys(skill.files).filter((f) => /\.(py|sh|js|mjs)$/.test(f)).map((file) => (
                <button key={file} type="button" className="ghost small" disabled={!skill.permissions.includes("run_command")}
                  onClick={() => void test(skill, file)}>{t.skills.test(file)}</button>
              ))}
              <button type="button" className="ghost small" onClick={() => setForm(toDraft(skill))}>{t.common.edit}</button>
              <a className="button ghost small" href={`/api/skills/${skill.id}/export`} download={`${skill.name}.skill.json`}>{t.skills.export}</a>
              <button type="button" className="ghost small" onClick={() => {
                if (confirm(t.skills.confirmDelete)) void attempt(() => api(`/api/skills/${skill.id}`, "DELETE"));
              }}>{t.common.delete}</button>
            </div>
            {run?.id === skill.id && <pre className="output" aria-live="polite">{run.output}</pre>}
          </li>
        ))}
      </ul>

      <form className="card form" onSubmit={submit}>
        <div className="row spread">
          <h2>{form.id ? t.skills.edit : t.skills.add}</h2>
          <label className="button ghost small">{t.skills.import}
            <input type="file" hidden accept=".json,application/json" onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }} />
          </label>
        </div>
        <label>{t.skills.name}<input required disabled={!!form.id} pattern="[a-z0-9][a-z0-9\-]{0,39}" value={form.name} onChange={(e) => patch({ name: e.target.value })} /></label>
        <label>{t.skills.description}<input required maxLength={300} value={form.description} onChange={(e) => patch({ description: e.target.value })} /></label>
        <label>{t.skills.version}<input required maxLength={30} value={form.version} onChange={(e) => patch({ version: e.target.value })} /></label>
        <label>{t.skills.instructions}<textarea required rows={5} value={form.instructions} onChange={(e) => patch({ instructions: e.target.value })} /></label>
        <fieldset>
          <legend>{t.skills.permissions}</legend>
          {SKILL_PERMISSIONS.map((permission) => (
            <label key={permission} className="check">
              <input type="checkbox" checked={form.permissions.includes(permission)} onChange={(e) => patch({
                permissions: e.target.checked ? [...form.permissions, permission] : form.permissions.filter((p) => p !== permission),
              })} /> <code>{permission}</code>
            </label>
          ))}
        </fieldset>
        {form.files.map(([name, content], index) => {
          const update = (next: [string, string]) => patch({ files: form.files.map((f, i) => (i === index ? next : f)) });
          return (
            <fieldset key={index}>
              <legend>{t.skills.file}</legend>
              <input required aria-label={t.skills.fileName} placeholder="hello.py" value={name} onChange={(e) => update([e.target.value, content])} />
              <textarea aria-label={t.skills.fileContent} rows={4} spellCheck={false} value={content} onChange={(e) => update([name, e.target.value])} />
              <button type="button" className="ghost small" onClick={() => patch({ files: form.files.filter((_, i) => i !== index) })}>{t.common.delete}</button>
            </fieldset>
          );
        })}
        <div className="row">
          <button type="button" className="ghost" onClick={() => patch({ files: [...form.files, ["", ""]] })}>{t.skills.addFile}</button>
          <button type="submit">{form.id ? t.common.save : t.skills.install}</button>
          <button type="button" className="ghost" onClick={() => setForm(blank())}>{t.common.cancel}</button>
        </div>
      </form>
    </div>
  );
}
