import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Archive, Bot, Blocks, ChartColumn, Folder, FolderKanban, Globe, MoreHorizontal, PanelLeft, Pin, Plus, Search, Settings, Sparkles, Terminal, X, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useState, type RefObject } from "react";
import { NavLink, useMatch, useNavigate } from "react-router";
import type { Conversation } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { groupConversations } from "@/lib/format";
import { spring } from "@/lib/motion";
import { useRunning } from "@/lib/runs";
import { cn } from "@/utils/cn";
import { useConversationActions } from "@/components/chat/ConversationActions";
import { IconButton } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Controls";
import { ContextMenu, DropdownMenu } from "@/components/ui/Menu";
import { Tooltip } from "@/components/ui/Tooltip";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  collapsed: boolean;
  mobile?: boolean;
  onNavigate?: () => void;
  onToggle: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

function NavItem({ icon: Icon, label, to, collapsed, onClick }: { icon: LucideIcon; label: string; to: string; collapsed: boolean; onClick?: () => void }) {
  const active = Boolean(useMatch(`${to}/*`));
  const link = (
    <NavLink to={to} onClick={onClick} aria-label={label}
      className={cn("group relative flex h-8 items-center gap-2.5 overflow-hidden rounded-md px-2.5 text-[13px] font-medium transition-colors",
        active ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg", collapsed && "w-9")}>
      {active && <motion.span layoutId="nav-bar" transition={spring} className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" />}
      <Icon size={16} strokeWidth={1.75} className={cn("shrink-0", active && "text-accent-text")} aria-hidden />
      {!collapsed && <span className="truncate whitespace-nowrap">{label}</span>}
    </NavLink>
  );
  return collapsed ? <Tooltip label={label} side="right">{link}</Tooltip> : link;
}

function Row({ conversation, onNavigate }: { conversation: Conversation; onNavigate?: () => void }) {
  const { t } = useI18n();
  const running = useRunning(conversation.id);
  const { items, dialogs } = useConversationActions(conversation);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const active = useMatch("/c/:id")?.params.id === conversation.id;
  return (
    <li className="group relative" onContextMenu={(e) => { e.preventDefault(); setPoint({ x: e.clientX, y: e.clientY }); }}>
      <NavLink to={`/c/${conversation.id}`} onClick={onNavigate}
        className={cn("flex h-8 items-center gap-2 rounded-md pl-2.5 pr-8 text-[13px] transition-colors",
          active ? "bg-active font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg")}>
        <span className="min-w-0 flex-1 truncate">{conversation.title || t.nav.untitled}</span>
        {running ? <Spinner size={12} className="text-accent" /> : conversation.pinned && <Pin size={11} className="shrink-0 text-subtle" aria-label={t.nav.pinned} />}
      </NavLink>
      <DropdownMenu items={items} align="end">
        <button type="button" aria-label={t.nav.options(conversation.title || t.nav.untitled)}
          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded text-subtle opacity-0 transition-opacity hover:bg-active hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100">
          <MoreHorizontal size={15} aria-hidden />
        </button>
      </DropdownMenu>
      <ContextMenu point={point} items={items} onClose={() => setPoint(null)} />
      {dialogs}
    </li>
  );
}

export function Sidebar({ collapsed, mobile, onNavigate, onToggle, searchRef }: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const query = useQuery({
    queryKey: ["conversations", search, archived],
    queryFn: () => api<Conversation[]>(`/api/conversations?q=${encodeURIComponent(search)}&archived=${archived}`),
    placeholderData: (previous) => previous,
  });
  const links: [string, string, LucideIcon][] = [
    ["/projects", t.nav.projects, FolderKanban], ["/skills", t.nav.skills, Blocks], ["/agents", t.nav.agents, Bot],
    ["/activity", t.nav.activity, Activity], ["/terminal", t.nav.terminal, Terminal], ["/files", t.nav.files, Folder],
    ["/research", t.nav.research, Globe], ["/usage", t.nav.usage, ChartColumn],
  ];
  const newChat = () => {
    void navigate("/");
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    onNavigate?.();
  };
  const logo = (
    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg">
      <Sparkles size={14} strokeWidth={2} aria-hidden />
    </span>
  );

  return (
    <nav aria-label={t.nav.sidebar} className="flex h-full min-h-0 flex-col" style={{ width: mobile ? "100%" : collapsed ? 56 : 272 }}>
      <div className={cn("flex h-12 shrink-0 items-center px-2.5", collapsed ? "justify-start" : "justify-between")}>
        {collapsed ? <IconButton icon={PanelLeft} label={t.nav.expand} shortcut="Ctrl B" side="right" size="lg" onClick={onToggle} /> : (
          <>
            <NavLink to="/" onClick={onNavigate} className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
              {logo}<span className="text-[14px] font-semibold tracking-tight">AsynxChat</span>
            </NavLink>
            {mobile
              ? <IconButton icon={X} label={t.nav.closeMenu} tooltip={false} onClick={onNavigate} />
              : <IconButton icon={PanelLeft} label={t.nav.collapse} shortcut="Ctrl B" onClick={onToggle} />}
          </>
        )}
      </div>

      <div className="shrink-0 space-y-1.5 px-2.5 pb-2 pt-1">
        <button type="button" onClick={newChat} aria-label={t.nav.newChat}
          className={cn("flex h-9 items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium shadow-xs transition-colors hover:border-border-strong hover:bg-surface-2",
            collapsed ? "w-9 justify-center px-0" : "w-full")}>
          <Plus size={16} strokeWidth={2} className="shrink-0 text-accent-text" aria-hidden />
          {!collapsed && <span className="flex-1 text-left">{t.nav.newChat}</span>}
        </button>
        {collapsed
          ? <IconButton icon={Search} label={t.nav.search} side="right" size="lg" className="!h-9 !w-9" onClick={() => { onToggle(); setTimeout(() => searchRef.current?.focus(), 260); }} />
          : (
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
              <input ref={searchRef} type="search" aria-label={t.nav.search} placeholder={t.nav.search} value={search} onChange={(e) => setSearch(e.target.value)}
                className="h-8 w-full rounded-md border border-transparent bg-transparent pl-8 pr-2 text-[13px] placeholder:text-subtle hover:bg-hover focus:border-accent focus:bg-surface focus:outline-none" />
            </div>
          )}
      </div>

      <div className="shrink-0 space-y-px px-2.5 pb-2">
        {links.map(([to, label, icon]) => <NavItem key={to} to={to} label={label} icon={icon} collapsed={collapsed} onClick={onNavigate} />)}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border px-2.5 py-2">
        {!collapsed && (
          <>
            {groupConversations(query.data ?? []).map(([bucket, items]) => (
              <div key={bucket} className="mb-3">
                <h2 className="px-2.5 pb-1 text-2xs font-medium uppercase tracking-wider text-subtle">{t.nav.buckets[bucket]}</h2>
                <ul className="space-y-px">{items.map((c) => <Row key={c.id} conversation={c} onNavigate={onNavigate} />)}</ul>
              </div>
            ))}
            {query.data?.length === 0 && <p className="px-2.5 py-4 text-xs text-subtle">{search ? t.nav.noResults : t.nav.noConversations}</p>}
          </>
        )}
      </div>

      <div className={cn("safe-bottom flex shrink-0 gap-1 border-t border-border p-2.5", collapsed ? "flex-col items-start" : "items-center")}>
        <div className={cn(!collapsed && "flex-1")}>
          <NavItem to="/settings" label={t.nav.settings} icon={Settings} collapsed={collapsed} onClick={onNavigate} />
        </div>
        {!collapsed && <IconButton icon={Archive} label={t.nav.archived} side="top" active={archived} aria-pressed={archived} onClick={() => setArchived(!archived)} />}
        <ThemeToggle side="top" />
      </div>
    </nav>
  );
}
