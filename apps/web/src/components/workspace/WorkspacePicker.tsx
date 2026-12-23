import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import type { Conversation } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Controls";

/** Files and shells belong to a conversation's sandbox, so the standalone pages choose one. */
export function useWorkspaceChoice() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = useQuery({ queryKey: ["conversations", "", false], queryFn: () => api<Conversation[]>("/api/conversations?q=&archived=false") });
  const selected = query.data?.find((c) => c.id === params.get("c")) ?? query.data?.[0];
  const create = async () => {
    const created = await api<Conversation>("/api/conversations", "POST", {});
    await query.refetch();
    setParams({ c: created.id }, { replace: true });
  };
  const picker = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-[200px] flex-1 sm:max-w-sm">
        <Select aria-label={t.workspacePicker.label} value={selected?.id ?? ""} onChange={(e) => setParams({ c: e.target.value }, { replace: true })}>
          {query.data?.map((c) => <option key={c.id} value={c.id}>{c.title || t.nav.untitled}{c.sharedFiles ? ` (${t.workspacePicker.shared})` : ""}</option>)}
        </Select>
      </div>
      <Button icon={Plus} onClick={() => void create()}>{t.workspacePicker.create}</Button>
      {selected && <Button variant="ghost" onClick={() => void navigate(`/c/${selected.id}`)}>{t.activity.open}</Button>}
    </div>
  );
  return { selected, picker, loading: query.isPending };
}
