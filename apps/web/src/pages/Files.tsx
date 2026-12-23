import { Folder } from "lucide-react";
import { useI18n } from "@/i18n";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, Spinner } from "@/components/ui/Controls";
import { FileBrowser } from "@/components/workspace/FileBrowser";
import { useWorkspaceChoice } from "@/components/workspace/WorkspacePicker";

export function Files() {
  const { t } = useI18n();
  const { selected, picker, loading } = useWorkspaceChoice();
  return (
    <>
      <PageHeader title={t.nav.files} />
      <PageBody>
        <p className="mb-4 text-[13px] text-muted">{t.workspacePicker.filesHint}</p>
        {picker}
        <div className="mt-5">
          {loading ? <Spinner /> : selected ? <FileBrowser key={selected.id} conversationId={selected.id} />
            : <EmptyState icon={Folder} title={t.workspacePicker.empty} />}
        </div>
      </PageBody>
    </>
  );
}
