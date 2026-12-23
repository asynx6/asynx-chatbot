import { SquareTerminal } from "lucide-react";
import { Suspense } from "react";
import { useI18n } from "@/i18n";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, Spinner } from "@/components/ui/Controls";
import { Terminal } from "@/components/workspace/WorkspacePanel";
import { useWorkspaceChoice } from "@/components/workspace/WorkspacePicker";

export function TerminalPage() {
  const { t } = useI18n();
  const { selected, picker, loading } = useWorkspaceChoice();
  return (
    <>
      <PageHeader title={t.nav.terminal} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:p-4">
        {picker}
        {loading ? <Spinner /> : selected
          ? <Suspense fallback={<Spinner />}><Terminal key={selected.id} conversationId={selected.id} /></Suspense>
          : <EmptyState icon={SquareTerminal} title={t.workspacePicker.empty} />}
      </div>
    </>
  );
}
