import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Checkpoint, FileChange } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Input } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useAction } from "./useAction";

export function Checkpoints({ conversationId, version, locked }: { conversationId: string; version: number; locked: boolean }) {
  const { t, language } = useI18n();
  const base = `/api/conversations/${conversationId}/checkpoints`;
  const query = useQuery({ queryKey: ["checkpoints", conversationId, version], queryFn: () => api<Checkpoint[]>(base) });
  const queryClient = useQueryClient();
  const { failure, attempt } = useAction();
  const [label, setLabel] = useState("");
  const [diff, setDiff] = useState<{ id: string; changes: FileChange[] } | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        void attempt(async () => { await api(base, "POST", { label }); setLabel(""); await query.refetch(); });
      }}>
        <Input aria-label={t.workspace.checkpointLabel} placeholder={t.workspace.checkpointLabel} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button type="submit" variant="primary" size="lg" disabled={locked}>{t.workspace.createCheckpoint}</Button>
      </form>
      {failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>}
      {query.data?.length === 0 && <EmptyState icon={History} title={t.workspace.noCheckpoints} className="py-10" />}
      <ul className="space-y-2">
        {query.data?.map((checkpoint) => (
          <li key={checkpoint.id} className="rounded-xl border border-border bg-surface p-3">
            <div className="text-[13px] font-medium">{checkpoint.label || formatDate(checkpoint.createdAt, language)}</div>
            <div className="text-xs text-subtle">{formatDate(checkpoint.createdAt, language)}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void attempt(async () =>
                setDiff({ id: checkpoint.id, changes: await api<FileChange[]>(`${base}/${checkpoint.id}/diff`) }))}>{t.workspace.changes}</Button>
              <Button size="sm" icon={RotateCcw} disabled={locked} onClick={() => setRestoring(checkpoint.id)}>{t.workspace.restore}</Button>
              <IconButton size="sm" icon={Trash2} label={t.common.delete} onClick={() => void attempt(async () => {
                await api(`${base}/${checkpoint.id}`, "DELETE");
                await query.refetch();
              })} />
            </div>
            {diff?.id === checkpoint.id && (
              <div className="diff mt-2 space-y-1.5">
                {diff.changes.length === 0 && <p className="text-xs text-muted">{t.workspace.noChanges}</p>}
                {diff.changes.map((change) => (
                  <details key={change.path} className="rounded-lg border border-border">
                    <summary className="cursor-pointer px-2.5 py-1.5 text-xs">
                      <Badge tone={change.change === "added" ? "success" : change.change === "removed" ? "danger" : "warning"}>{t.workspace[change.change]}</Badge>{" "}
                      <code className="font-mono">{change.path}</code>
                    </summary>
                    <pre className="m-0 overflow-x-auto border-t border-border bg-code p-2.5 font-mono text-xs">{change.diff.split("\n").map((line, i) => (
                      <span key={i} className={line.startsWith("+") ? "diff-add" : line.startsWith("-") ? "diff-del" : ""}>{line}{"\n"}</span>
                    ))}</pre>
                  </details>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog open={restoring !== null} onClose={() => setRestoring(null)} title={t.workspace.restore} description={t.workspace.confirmRestore} confirmLabel={t.workspace.restore}
        onConfirm={() => {
          const id = restoring;
          void attempt(async () => {
            await api(`${base}/${id}/restore`, "POST");
            setDiff(null);
            await queryClient.invalidateQueries({ queryKey: ["files", conversationId] });
          });
        }} />
    </div>
  );
}
