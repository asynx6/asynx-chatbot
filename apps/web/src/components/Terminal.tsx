import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm } from "@xterm/xterm";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { CommandEvent } from "../../../../packages/shared/src";
import { useI18n } from "../i18n";
import { api, stream } from "../lib/api";
import { Button } from "./ui/Button";

const bufferText = (terminal: Xterm) => {
  const buffer = terminal.buffer.active;
  return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? "").join("\n").trimEnd();
};

export function Terminal({ conversationId }: { conversationId: string }) {
  const { t, error } = useI18n();
  const queryClient = useQueryClient();
  const host = useRef<HTMLDivElement>(null);
  const xterm = useRef<Xterm | null>(null);
  const session = useRef<{ abort: AbortController; id: string | null; pending: string; sending: boolean } | null>(null);
  const [running, setRunning] = useState(false);
  const base = `/api/conversations/${conversationId}/terminal`;

  /** Keystrokes are sent one request at a time so they arrive in order. */
  const flush = async () => {
    const current = session.current;
    if (!current?.id || current.sending) return;
    current.sending = true;
    try {
      while (current.pending) {
        const data = current.pending.slice(0, 16_000);
        current.pending = current.pending.slice(data.length);
        await api(`${base}/${current.id}`, "POST", { data });
      }
    } catch (e) {
      xterm.current?.writeln(`\r\n${error(e)}`);
    }
    current.sending = false;
  };

  useEffect(() => {
    const terminal = new Xterm({ convertEol: false, screenReaderMode: true, fontSize: 13, theme: { background: "#0e0e10", foreground: "#dcdce0" } });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host.current!);
    xterm.current = terminal;
    terminal.onData((data) => {
      if (!session.current) return;
      session.current.pending += data;
      void flush();
    });
    terminal.onResize((size) => {
      const id = session.current?.id;
      if (id) void api(`${base}/${id}`, "POST", { size }).catch(() => {});
    });
    const observer = new ResizeObserver(() => { if (host.current?.offsetParent) fit.fit(); });
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      session.current?.abort.abort();
      terminal.dispose();
    };
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    const terminal = xterm.current!;
    const abort = new AbortController();
    session.current = { abort, id: null, pending: "", sending: false };
    setRunning(true);
    terminal.reset();
    terminal.focus();
    try {
      await stream<CommandEvent>(base, { cols: Math.max(terminal.cols, 2), rows: Math.max(terminal.rows, 2) }, (event) => {
        if (event.type === "output") terminal.write(event.chunk);
        else if (event.type === "ready") { session.current!.id = event.terminalId; void flush(); }
        else if (event.type === "error") terminal.writeln(error(event.code));
        else terminal.writeln(`\r\n[${t.workspace.exit(String(event.exitCode ?? "-"))}]`);
      }, abort.signal);
    } catch (e) {
      if (!abort.signal.aborted) terminal.writeln(error(e));
    }
    session.current = null;
    setRunning(false);
    await queryClient.invalidateQueries({ queryKey: ["files", conversationId] });
  };

  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bufferText(xterm.current!)], { type: "text/plain" }));
    link.download = "terminal.log";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <p className="text-xs text-muted">{t.workspace.terminalHint}</p>
      <div className="flex flex-wrap gap-2">
        {running
          ? <Button size="sm" variant="danger" onClick={() => session.current?.abort.abort()}>{t.chat.stop}</Button>
          : <Button size="sm" variant="primary" onClick={() => void start()}>{t.workspace.startShell}</Button>}
        <Button size="sm" onClick={() => void navigator.clipboard.writeText(bufferText(xterm.current!))}>{t.common.copy}</Button>
        <Button size="sm" onClick={download}>{t.workspace.downloadLog}</Button>
        <Button size="sm" onClick={() => xterm.current?.clear()}>{t.workspace.clear}</Button>
      </div>
      <div className="min-h-[220px] min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-term p-2">
        <div className="h-full" ref={host} />
      </div>
    </div>
  );
}
