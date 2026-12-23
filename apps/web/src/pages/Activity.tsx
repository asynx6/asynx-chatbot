import { useQuery } from "@tanstack/react-query";
import { Activity as ActivityIcon, RefreshCw } from "lucide-react";
import { Link } from "react-router";
import type { AuditEntry } from "../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Spinner } from "@/components/ui/Controls";

export function Activity() {
  const { t, error, language } = useI18n();
  const query = useQuery({ queryKey: ["activity"], queryFn: () => api<AuditEntry[]>("/api/activity"), staleTime: 0 });
  const names = t.activity.actions as Record<string, string>;
  return (
    <>
      <PageHeader title={t.nav.activity} actions={<IconButton icon={RefreshCw} label={t.activity.refresh} onClick={() => void query.refetch()} />} />
      <PageBody>
        <p className="mb-5 text-[13px] text-muted">{t.activity.intro}</p>
        {query.isPending && <Spinner />}
        {query.error && <p className="text-danger">{error(query.error)}</p>}
        {query.data?.length === 0 && <EmptyState icon={ActivityIcon} title={t.activity.empty} />}
        {Boolean(query.data?.length) && (
          <ul className="activity-list divide-y divide-border rounded-xl border border-border bg-surface">
            {query.data?.map((entry) => {
              const { conversationId, tool, path, skill, file, status } = entry.detail as Record<string, string | undefined>;
              const detail = [tool, path, skill, file, status].filter(Boolean).join(" · ");
              return (
                <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <span className="text-[13px] font-medium">{names[entry.action] ?? entry.action}</span>
                  {detail && <Badge className="max-w-full truncate font-mono">{detail}</Badge>}
                  {conversationId && <Link className="text-xs text-accent-text underline" to={`/c/${conversationId}`}>{t.activity.open}</Link>}
                  <time className="ml-auto text-xs text-subtle" dateTime={entry.createdAt}>{formatDate(entry.createdAt, language)}</time>
                </li>
              );
            })}
          </ul>
        )}
      </PageBody>
    </>
  );
}
