import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import type { Checkpoint, CommandEvent, FileChange, FileEntry } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api, stream, imageSource } from "../lib/api";

interface Props { conversationId: string; version: number; locked: boolean; onClose: () => void }

function useAction() {
  const { error } = useI18n();
  const [failure, setFailure] = useState<string | null>(null);
  const attempt = async (action: () => Promise<unknown>) => {
    setFailure(null);
    try {
      await action();
    } catch (e) {
      setFailure(error(e));
    }
  };
  return { failure, attempt };
}

const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

function Preview({ src, alt }: { src: string; alt: string }) {
  const image = useQuery({ queryKey: ["image", src], queryFn: () => imageSource(src), gcTime: 0 });
  return image.data ? <img src={image.data} alt={alt} /> : null;
}

function Files({ conversationId, version, locked }: Props) {
  const { t, error } = useI18n();
  const base = `/api/conversations/${conversationId}`;
  const query = useQuery({ queryKey: ["files", conversationId, version], queryFn: () => api<FileEntry[]>(`${base}/files`) });
  const { failure, attempt } = useAction();
  const [open, setOpen] = useState<{ path: string; content: string; binary: boolean; image: boolean } | null>(null);
  const [newPath, setNewPath] = useState("");
  const url = (path: string) => `path=${encodeURIComponent(path)}`;

  const show = (path: string) => attempt(async () => {
    const data = await api<{ content: string; binary: boolean; image: boolean }>(`${base}/file?${url(path)}`);
    setOpen({ path, ...data });
  });
  const put = async (path: string, content: string, encoding: "utf8" | "base64" = "utf8") => {
    await api(`${base}/file`, "PUT", { path, content, encoding });
    await query.refetch();
  };

  if (open) {
    return (
      <div className="panel-body editor">
        <div className="row spread">
          <code className="truncate">{open.path}</code>
          <button type="button" className="ghost small" onClick={() => setOpen(null)}>{t.common.close}</button>
        </div>
        {open.image ? <Preview src={`${base}/raw?${url(open.path)}`} alt={open.path} />
          : open.binary ? <p className="muted">{t.workspace.binary}</p>
          : <textarea aria-label={open.path} spellCheck={false} value={open.content}
              onChange={(e) => setOpen({ ...open, content: e.target.value })} />}
        <div className="row">
          {!open.binary && <button type="button" disabled={locked} onClick={() => void attempt(() => put(open.path, open.content))}>{t.common.save}</button>}
          <a className="button ghost" href={`${base}/raw?${url(open.path)}`} download>{t.common.download}</a>
          <button type="button" className="danger" disabled={locked} onClick={() => {
            if (!confirm(t.workspace.confirmDeleteFile(open.path))) return;
            void attempt(async () => { await api(`${base}/file?${url(open.path)}`, "DELETE"); setOpen(null); await query.refetch(); });
          }}>{t.common.delete}</button>
        </div>
        {failure && <p className="error" role="alert">{failure}</p>}
      </div>
    );
  }
  return (
    <div className="panel-body">
      <label className="button ghost">
        {t.workspace.upload}
        <input type="file" multiple hidden disabled={locked} onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void attempt(async () => { for (const file of files) await put(file.name, await toBase64(file), "base64"); });
        }} />
      </label>
      <form className="row" onSubmit={(e) => {
        e.preventDefault();
        const path = newPath.trim();
        if (!path) return;
        void attempt(async () => {
          if (query.data?.some((f) => f.path === path)) return show(path); // never blank an existing file
          await put(path, "");
          setNewPath("");
          setOpen({ path, content: "", binary: false, image: false });
        });
      }}>
        <input aria-label={t.workspace.newFile} placeholder={t.workspace.pathPlaceholder} value={newPath} onChange={(e) => setNewPath(e.target.value)} />
        <button type="submit" className="ghost" disabled={locked}>{t.common.create}</button>
      </form>
      {failure && <p className="error" role="alert">{failure}</p>}
      {query.isPending && <p className="muted">{t.common.loading}</p>}
      {query.error && <p className="error">{error(query.error)}</p>}
      {query.data?.length === 0 && <p className="muted">{t.workspace.noFiles}</p>}
      <ul className="list">
        {query.data?.map((file) => (
          <li key={file.path}>
            <button type="button" className="ghost file" onClick={() => void show(file.path)}>
              <span className="truncate">{file.path}</span>
              <span className="muted">{file.size.toLocaleString()} B</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// eslint-disable-next-line no-control-regex
const stripAnsi = (value: string) => value.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

function Terminal({ conversationId, locked }: Props) {
  const { t, error } = useI18n();
  const [command, setCommand] = useState("");
  const [output, setOutput] = useState("");
  const controller = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const queryClient = useQueryClient();
  const append = (text: string) => setOutput((o) => (o + text).slice(-200_000));

  const run = async (event: FormEvent) => {
    event.preventDefault();
    const value = command.trim();
    if (!value || running || locked) return;
    setRunning(true);
    setCommand("");
    append(`$ ${value}\n`);
    controller.current = new AbortController();
    try {
      await stream<CommandEvent>(`/api/conversations/${conversationId}/commands`, { command: value }, (e) => {
        if (e.type === "output") append(stripAnsi(e.chunk));
        else if (e.type === "error") append(`${error(e.code)}\n`);
        else append(`\n[${t.workspace.exit(String(e.exitCode ?? "-"))}${e.timedOut ? ` · ${t.workspace.timedOut}` : ""}${e.truncated ? ` · ${t.workspace.truncated}` : ""}]\n`);
      }, controller.current.signal);
    } catch (e) {
      append(controller.current.signal.aborted ? "^C\n" : `${error(e)}\n`);
    }
    setRunning(false);
    await queryClient.invalidateQueries({ queryKey: ["files", conversationId] });
  };

  return (
    <div className="panel-body terminal">
      <p className="muted">{t.workspace.terminalHint}</p>
      <pre aria-live="polite">{output}</pre>
      <form className="row" onSubmit={(e) => void run(e)}>
        <input aria-label={t.workspace.command} placeholder={t.workspace.command} value={command} spellCheck={false}
          autoCapitalize="off" onChange={(e) => setCommand(e.target.value)} />
        {running
          ? <button type="button" className="danger" onClick={() => controller.current?.abort()}>{t.chat.stop}</button>
          : <button type="submit" disabled={locked}>{t.workspace.run}</button>}
      </form>
      <button type="button" className="ghost small" onClick={() => setOutput("")}>{t.workspace.clear}</button>
    </div>
  );
}

function Checkpoints({ conversationId, version, locked }: Props) {
  const { t, language } = useI18n();
  const base = `/api/conversations/${conversationId}/checkpoints`;
  const query = useQuery({ queryKey: ["checkpoints", conversationId, version], queryFn: () => api<Checkpoint[]>(base) });
  const queryClient = useQueryClient();
  const { failure, attempt } = useAction();
  const [label, setLabel] = useState("");
  const [diff, setDiff] = useState<{ id: string; changes: FileChange[] } | null>(null);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="panel-body">
      <form className="row" onSubmit={(e) => {
        e.preventDefault();
        void attempt(async () => { await api(base, "POST", { label }); setLabel(""); await query.refetch(); });
      }}>
        <input aria-label={t.workspace.checkpointLabel} placeholder={t.workspace.checkpointLabel} value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="submit" disabled={locked}>{t.workspace.createCheckpoint}</button>
      </form>
      {failure && <p className="error" role="alert">{failure}</p>}
      {query.data?.length === 0 && <p className="muted">{t.workspace.noCheckpoints}</p>}
      <ul className="list">
        {query.data?.map((checkpoint) => (
          <li key={checkpoint.id} className="card">
            <strong>{checkpoint.label || date.format(new Date(checkpoint.createdAt))}</strong>
            <span className="muted">{date.format(new Date(checkpoint.createdAt))}</span>
            <div className="row">
              <button type="button" className="ghost small" onClick={() => void attempt(async () =>
                setDiff({ id: checkpoint.id, changes: await api<FileChange[]>(`${base}/${checkpoint.id}/diff`) }))}>{t.workspace.changes}</button>
              <button type="button" className="ghost small" disabled={locked} onClick={() => {
                if (!confirm(t.workspace.confirmRestore)) return;
                void attempt(async () => {
                  await api(`${base}/${checkpoint.id}/restore`, "POST");
                  setDiff(null);
                  await queryClient.invalidateQueries({ queryKey: ["files", conversationId] });
                });
              }}>{t.workspace.restore}</button>
              <button type="button" className="ghost small" onClick={() => void attempt(async () => {
                await api(`${base}/${checkpoint.id}`, "DELETE");
                await query.refetch();
              })}>{t.common.delete}</button>
            </div>
            {diff?.id === checkpoint.id && (diff.changes.length === 0
              ? <p className="muted">{t.workspace.noChanges}</p>
              : diff.changes.map((change) => (
                <details key={change.path} className="diff">
                  <summary><span className="badge">{t.workspace[change.change]}</span> <code>{change.path}</code></summary>
                  <pre>{change.diff.split("\n").map((line, i) => (
                    <span key={i} className={line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : ""}>{line}{"\n"}</span>
                  ))}</pre>
                </details>
              )))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Workspace(props: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"files" | "terminal" | "checkpoints">("files");
  return (
    <aside className="workspace" aria-label={t.chat.workspace}>
      <div className="tabs" role="tablist">
        {(["files", "terminal", "checkpoints"] as const).map((name) => (
          <button key={name} type="button" role="tab" aria-selected={tab === name} className="ghost" onClick={() => setTab(name)}>{t.workspace[name]}</button>
        ))}
        <button type="button" className="ghost" aria-label={t.common.close} onClick={props.onClose}>✕</button>
      </div>
      {tab === "files" && <Files {...props} />}
      {/* The terminal stays mounted so its output survives tab switches. */}
      <div hidden={tab !== "terminal"} className="tab-fill"><Terminal {...props} /></div>
      {tab === "checkpoints" && <Checkpoints {...props} />}
    </aside>
  );
}
