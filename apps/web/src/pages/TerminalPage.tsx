import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, History, ShieldAlert, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, Spinner } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useWorkspace } from "@/lib/workspace";
import { useSettings } from "@/lib/settings";
import { api, server } from "@/lib/api";
import { FILES_CHANGED } from "@/lib/events";
import { useMediaQuery } from "@/lib/hooks";
import { navigate } from "@/lib/router";
import { cn } from "@/utils/cn";

interface Entry {
  id: number;
  cmd: string;
  out: string[];
  code: number;
  ms: number;
  running?: boolean;
}

const WRITE = /(^|[;&|]\s*)(touch|rm|del|mv|cp|mkdir|rmdir|ren|move|copy|Remove-Item|Set-Content|Add-Content|New-Item|Move-Item|Copy-Item)\b|>/i;

function help() {
  const { mode, shell, system } = server.terminal;
  return [
    ...(mode === "host"
      ? [`Commands run in ${shell} directly on this ${system} computer, with network access.`, "They have the same rights as the person who started AsynxChat."]
      : ["Commands run in an isolated Linux sandbox without network access,", "on the files of your Files workspace."]),
    "The directory you change to with cd is kept for the next command.",
    "",
    "  history, clear, help   handled by this page",
    `  anything else          run with ${shell}`,
  ];
}

export function TerminalPage() {
  const { files } = useWorkspace();
  const { settings } = useSettings();
  const wide = useMediaQuery("(min-width: 1024px)");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [hist, setHist] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState<number | null>(null);
  const [showHist, setShowHist] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const [granted, setGranted] = useState(false);
  const host = server.terminal.mode === "host";
  const prompt = server.terminal.shell === "PowerShell" ? ">" : "$";
  const [cwd, setCwd] = useState(host ? "workspace" : "/workspace");
  const idRef = useRef(1);
  const inRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const disabled = !settings.tools.terminal || settings.permissions.terminal === "deny";
  const busy = entries.some((e) => e.running);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries]);

  const exec = async (cmd: string): Promise<{ out: string[]; code: number }> => {
    if (cmd === "help") return { out: help(), code: 0 };
    if (cmd === "history") return { out: hist.map((h, i) => `${(i + 1).toString().padStart(4)}  ${h}`), code: 0 };
    if (WRITE.test(cmd) && settings.permissions.fileWrite === "deny") return { out: ["permission denied: file writes are disabled in Settings > Permissions"], code: 1 };
    try {
      const r = await api<{ output: string; code: number; cwd?: string }>("/api/terminal", "POST", { command: cmd });
      if (r.cwd) setCwd(r.cwd);
      window.dispatchEvent(new Event(FILES_CHANGED));
      return { out: r.output ? r.output.replace(/\n$/, "").split("\n") : [], code: r.code };
    } catch {
      return { out: ["The terminal is not available. Try again."], code: 1 };
    }
  };

  const run = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setHist((h) => [...h, cmd]);
    setHIdx(null);
    setInput("");
    if (cmd === "clear") return setEntries([]);
    const id = idRef.current++;
    const t0 = performance.now();
    setEntries((l) => [...l, { id, cmd, out: [], code: 0, ms: 0, running: true }]);
    void exec(cmd).then((r) => setEntries((l) => l.map((e) => (e.id === id ? { ...e, ...r, ms: Math.round(performance.now() - t0), running: false } : e))));
  };

  const submit = () => {
    const cmd = input.trim();
    if (!cmd || busy || disabled) return;
    if (WRITE.test(cmd) && settings.permissions.fileWrite === "ask" && !granted) return setPending(cmd);
    run(cmd);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!hist.length) return;
      const i = hIdx === null ? hist.length - 1 : Math.max(0, hIdx - 1);
      setHIdx(i);
      setInput(hist[i]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (hIdx === null) return;
      const i = hIdx + 1;
      if (i >= hist.length) (setHIdx(null), setInput(""));
      else (setHIdx(i), setInput(hist[i]));
    } else if (e.key === "Tab") {
      e.preventDefault();
      const parts = input.split(" ");
      const last = parts[parts.length - 1];
      if (parts.length < 2) return;
      const m = files.filter((f) => f.name.startsWith(last));
      if (m.length === 1) setInput([...parts.slice(0, -1), m[0].name].join(" "));
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setEntries([]);
    }
  };

  const history = useMemo(() => [...entries].filter((e) => !e.running).reverse(), [entries]);
  const histOpen = showHist && wide;

  return (
    <>
      <PageHeader
        title="Terminal"
        subtitle={host ? `This computer · ${server.terminal.system} · ${server.terminal.shell}` : "Isolated sandbox"}
        actions={
          <>
            {wide && <IconButton icon={History} label="Toggle history" active={showHist} onClick={() => setShowHist(!showHist)} />}
            <Button icon={Trash2} onClick={() => setEntries([])} disabled={!entries.length}>Clear</Button>
          </>
        }
      />
      <div className="flex min-h-0 flex-1 gap-4 p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-term text-term-fg shadow-md" onClick={() => window.getSelection()?.isCollapsed && inRef.current?.focus()}>
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-white/10 px-3.5">
            <span className="min-w-0 truncate font-mono text-xs text-white/50" title={cwd}>{cwd}</span>
            <span className="ml-auto flex items-center gap-1.5 text-xs text-white/50">
              {busy ? <><Spinner size={11} /> Running</> : <><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Ready</>}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3.5 font-mono text-[13px] leading-6" role="log" aria-live="polite">
            {disabled && (
              <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-400/30 bg-amber-400/10 p-3 font-sans text-xs text-amber-200">
                <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
                <span>The terminal is disabled in Settings. <button className="underline" onClick={() => navigate("/settings/tools")}>Open tool settings</button></span>
              </div>
            )}
            {entries.length === 0 && !disabled && (
              <div className="mb-2 text-white/50">
                <p>{host ? `${server.terminal.shell} on this computer — commands are real and not sandboxed.` : "AsynxChat sandbox — a shell on your workspace files."}</p>
                <p>Type <span className="text-white/80">help</span> to list commands. Use the Up and Down arrow keys for history and Tab to complete file names.</p>
              </div>
            )}
            {entries.map((e) => (
              <div key={e.id} className="mb-2">
                <div className="flex gap-2"><span className="select-none text-emerald-400">{prompt}</span><span className="break-all">{e.cmd}</span></div>
                {e.running ? <div className="text-white/40"><Spinner size={12} /></div> : e.out.length > 0 && <pre className={cn("m-0 whitespace-pre-wrap break-words font-mono", e.code !== 0 ? "text-red-300" : "text-white/75")}>{e.out.join("\n")}</pre>}
              </div>
            ))}
            <div className="flex items-center gap-2">
              <span className="select-none text-emerald-400">{prompt}</span>
              <input
                ref={inRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => (e.key === "Enter" ? submit() : onKey(e))}
                disabled={disabled}
                autoFocus={wide}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-label="Terminal input"
                placeholder={disabled ? "Terminal disabled" : ""}
                className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-term-fg caret-emerald-400 outline-none placeholder:text-white/30"
              />
            </div>
            <div ref={endRef} />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {histOpen && (
            <motion.aside initial={{ width: 0, opacity: 0 }} animate={{ width: 280, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="shrink-0 overflow-hidden">
              <div className="flex h-full w-[280px] flex-col rounded-xl border border-border bg-surface">
                <div className="flex h-9 items-center justify-between border-b border-border px-3.5"><span className="text-xs font-medium text-muted">Command history</span><Badge>{history.length}</Badge></div>
                <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
                  {history.length === 0 && <li className="px-2 py-6 text-center text-xs text-subtle">Executed commands appear here.</li>}
                  {history.map((e) => (
                    <li key={e.id}>
                      <button onClick={() => { setInput(e.cmd); inRef.current?.focus(); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-hover">
                        {e.code === 0 ? <Check size={13} className="shrink-0 text-success" aria-label="Succeeded" /> : <X size={13} className="shrink-0 text-danger" aria-label={`Exit ${e.code}`} />}
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">{e.cmd}</span>
                        <span className="font-mono text-2xs text-subtle">{e.ms}ms</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
      <ConfirmDialog open={!!pending} onClose={() => setPending(null)} onConfirm={() => { setGranted(true); if (pending) run(pending); }} title="Allow file changes?" description="This command modifies files in your workspace. You can change this default in Settings > Permissions." confirmLabel="Allow for this session" />
    </>
  );
}
