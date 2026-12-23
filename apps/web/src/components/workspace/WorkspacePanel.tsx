import { X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useI18n } from "@/i18n";
import { IconButton } from "@/components/ui/Button";
import { Spinner, Tabs } from "@/components/ui/Controls";
import { Checkpoints } from "./Checkpoints";
import { FileBrowser } from "./FileBrowser";

// Loaded on demand: the terminal emulator is large.
export const Terminal = lazy(async () => ({ default: (await import("@/components/Terminal")).Terminal }));

export function WorkspacePanel({ conversationId, version, locked, onClose }: { conversationId: string; version: number; locked: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"files" | "terminal" | "checkpoints">("files");
  return (
    <aside aria-label={t.chat.workspace}
      className="fixed inset-0 z-40 flex min-h-0 flex-col bg-bg md:static md:z-auto md:w-[min(440px,42vw)] md:shrink-0 md:border-l md:border-border">
      <div className="flex h-12 shrink-0 items-end gap-2 px-3">
        <Tabs value={tab} onChange={setTab} className="min-w-0 flex-1 !border-b-0"
          options={(["files", "terminal", "checkpoints"] as const).map((value) => ({ value, label: t.workspace[value] }))} />
        <IconButton icon={X} label={t.common.close} onClick={onClose} className="mb-2" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col border-t border-border">
        {tab === "files" && <div className="min-h-0 flex-1 overflow-y-auto p-3"><FileBrowser conversationId={conversationId} version={version} locked={locked} /></div>}
        {/* The terminal stays mounted so its output survives tab switches. */}
        <div hidden={tab !== "terminal"} className="flex min-h-0 flex-1 flex-col p-3 [&[hidden]]:hidden">
          <Suspense fallback={<Spinner />}><Terminal conversationId={conversationId} /></Suspense>
        </div>
        {tab === "checkpoints" && <div className="min-h-0 flex-1 overflow-y-auto p-3"><Checkpoints conversationId={conversationId} version={version} locked={locked} /></div>}
      </div>
    </aside>
  );
}
