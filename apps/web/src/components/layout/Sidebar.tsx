import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, Bot, Blocks, Download, FolderKanban, Folder, Globe, MoreHorizontal, PanelLeft, Pin, PinOff, Plus, Search, Settings, Sparkles, SquarePen, Terminal, Trash2, MessageSquare, X, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import { useRoute, navigate, toPublic } from "@/lib/router";
import { useChat } from "@/lib/chat";
import { useSettings } from "@/lib/settings";
import { useWorkspace } from "@/lib/workspace";
import { conversationToMarkdown, download, groupConversations } from "@/lib/format";
import type { Conversation } from "@/lib/types";
import { IconButton } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { ContextMenu, DropdownMenu, type MenuItem } from "@/components/ui/Menu";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Kbd, Spinner } from "@/components/ui/Controls";
import { ThemeToggle } from "./ThemeToggle";
import { spring } from "@/lib/motion";

interface Props {
  collapsed: boolean;
  mobile?: boolean;
  onNavigate?: () => void;
  onToggle: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
}

const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/skills", label: "Skills", icon: Blocks },
  { to: "/agents", label: "Agents", icon: Bot },
  { to: "/activity", label: "Activity", icon: Activity },
  { to: "/terminal", label: "Terminal", icon: Terminal },
  { to: "/files", label: "Files", icon: Folder },
  { to: "/research", label: "Research", icon: Globe },
];

function NavItem({ icon: Icon, label, to, active, collapsed, onClick }: { icon: LucideIcon; label: string; to: string; active: boolean; collapsed: boolean; onClick?: () => void }) {
  const btn = (
    <a
      href={toPublic(to)}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-8 items-center gap-2.5 overflow-hidden rounded-md px-2.5 text-[13px] font-medium transition-colors",
        active ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg",
        collapsed && "w-9",
      )}
    >
      {active && <motion.span layoutId="nav-bar" transition={spring} className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" />}
      <Icon size={16} strokeWidth={1.75} className={cn("shrink-0", active && "text-accent-text")} aria-hidden />
      <span className={cn("truncate whitespace-nowrap transition-opacity duration-150", collapsed && "opacity-0")}>{label}</span>
    </a>
  );
  return collapsed ? (
    <Tooltip label={label} side="right">
      {btn}
    </Tooltip>
  ) : (
    btn
  );
}

function ConversationRow({ c, active, onOpen, onMenu, items, editing, setEditing }: { c: Conversation; active: boolean; onOpen: () => void; onMenu: (p: { x: number; y: number }) => void; items: MenuItem[]; editing: boolean; setEditing: (v: boolean) => void }) {
  const { rename, isRunning } = useChat();
  const [val, setVal] = useState(c.title);
  const running = isRunning(c.id);
  const commit = () => {
    rename(c.id, val);
    setEditing(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setEditing(false);
  };
  return (
    <motion.div layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }); }} className="group relative">
      {editing ? (
        <input
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={onKey}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Rename conversation"
          className="h-8 w-full rounded-md border border-accent bg-surface px-2.5 text-[13px] outline-none shadow-[var(--ring)]"
        />
      ) : (
        <>
          <a
            href={toPublic(`/chat/${c.id}`)}
            onClick={onOpen}
            aria-current={active ? "page" : undefined}
            className={cn("flex h-8 items-center gap-2 rounded-md pl-2.5 pr-8 text-[13px] transition-colors", active ? "bg-active font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg")}
          >
            <span className="min-w-0 flex-1 truncate">{c.title}</span>
            {running && <Spinner size={12} className="text-accent" />}
            {c.pinned && !running && <Pin size={11} className="shrink-0 text-subtle" aria-hidden />}
          </a>
          <DropdownMenu items={items} align="end">
            <button aria-label={`Options for ${c.title}`} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded text-subtle opacity-0 transition-opacity hover:bg-active hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100">
              <MoreHorizontal size={15} aria-hidden />
            </button>
          </DropdownMenu>
        </>
      )}
    </motion.div>
  );
}

export function Sidebar({ collapsed, mobile, onNavigate, onToggle, searchRef }: Props) {
  const route = useRoute();
  const chat = useChat();
  const { projects } = useWorkspace();
  const { settings } = useSettings();
  const [query, setQuery] = useState("");
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Conversation | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chat.conversations;
    return chat.conversations.filter((c) => c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q)));
  }, [chat.conversations, query]);
  const groups = useMemo(() => groupConversations(filtered), [filtered]);

  const activeChatId = route.section === "chat" ? route.param : undefined;

  const doDelete = (c: Conversation) => {
    chat.remove(c.id);
    if (activeChatId === c.id) navigate("/");
  };
  const itemsFor = (c: Conversation): MenuItem[] => [
    { label: "Rename", icon: SquarePen, onSelect: () => setTimeout(() => setEditing(c.id), 0) },
    { label: c.pinned ? "Unpin" : "Pin to top", icon: c.pinned ? PinOff : Pin, onSelect: () => chat.togglePin(c.id) },
    { label: "Export as Markdown", icon: Download, onSelect: () => download(`${c.title.replace(/[^\w-]+/g, "-")}.md`, conversationToMarkdown(c)) },
    { type: "separator" },
    { type: "label", label: "Project" },
    { label: "No project", checked: !c.projectId, onSelect: () => chat.moveToProject(c.id, undefined) },
    ...projects.slice(0, 5).map((p) => ({ label: p.name, icon: FolderKanban, checked: c.projectId === p.id, onSelect: () => chat.moveToProject(c.id, p.id) })),
    { type: "separator" },
    { label: "Delete", icon: Trash2, danger: true, onSelect: () => (settings.security.confirmDelete ? setToDelete(c) : doDelete(c)) },
  ];

  const ctxConv = ctx ? chat.conversations.find((c) => c.id === ctx.id) : undefined;
  const newChat = () => {
    navigate("/");
    onNavigate?.();
  };

  return (
    <div className="flex h-full min-h-0 flex-col" style={{ width: mobile ? "100%" : collapsed ? 56 : 272 }}>
      {/* Brand */}
      <div className={cn("flex h-12 shrink-0 items-center px-2.5", collapsed ? "justify-start" : "justify-between")}>
        {collapsed ? (
          <Tooltip label="Expand sidebar" shortcut="Ctrl B" side="right">
            <button onClick={onToggle} aria-label="Expand sidebar" className="group relative flex h-9 w-9 items-center justify-center rounded-md hover:bg-hover">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg transition-opacity group-hover:opacity-0">
                <Sparkles size={14} strokeWidth={2} aria-hidden />
              </span>
              <PanelLeft size={17} strokeWidth={1.75} className="absolute text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </button>
          </Tooltip>
        ) : (
          <>
            <a href="/" onClick={onNavigate} className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg">
                <Sparkles size={14} strokeWidth={2} aria-hidden />
              </span>
              <span className="text-[14px] font-semibold tracking-tight">AsynxChat</span>
            </a>
            {mobile ? <IconButton icon={X} label="Close menu" onClick={onNavigate} /> : <IconButton icon={PanelLeft} label="Collapse sidebar" shortcut="Ctrl B" onClick={onToggle} />}
          </>
        )}
      </div>

      {/* Actions */}
      <div className="shrink-0 space-y-1.5 px-2.5 pb-2 pt-1">
        {collapsed ? (
          <>
            <Tooltip label="New chat" shortcut="Ctrl Shift O" side="right">
              <button onClick={newChat} aria-label="New chat" className="flex h-9 w-9 items-center justify-center rounded-md bg-accent-soft text-accent-text transition-colors hover:bg-active">
                <Plus size={17} strokeWidth={2} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip label="Search" shortcut="Ctrl K" side="right">
              <button
                onClick={() => {
                  onToggle();
                  setTimeout(() => searchRef.current?.focus(), 260);
                }}
                aria-label="Search conversations"
                className="flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg"
              >
                <Search size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </Tooltip>
          </>
        ) : (
          <>
            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={newChat}
              className="flex h-9 w-full items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium shadow-xs transition-colors hover:border-border-strong hover:bg-surface-2"
            >
              <Plus size={16} strokeWidth={2} className="text-accent-text" aria-hidden />
              <span className="flex-1 text-left">New chat</span>
              {!mobile && (
                <Kbd>Ctrl+Shift+O</Kbd>
              )}
            </motion.button>
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                ref={searchRef}
                id="sidebar-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && (setQuery(""), e.currentTarget.blur())}
                placeholder="Search chats"
                aria-label="Search conversations"
                className="h-8 w-full rounded-md border border-transparent bg-active pl-8 pr-9 text-[13px] text-fg placeholder:text-subtle transition-[border-color,background-color,box-shadow] hover:bg-hover focus:border-accent focus:bg-surface focus:shadow-[var(--ring)] focus:outline-none"
              />
              {query ? (
                <button onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-subtle hover:text-fg">
                  <X size={13} />
                </button>
              ) : (
                !mobile && (
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
                    <Kbd>Ctrl K</Kbd>
                  </span>
                )
              )}
            </div>
          </>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Workspace" className="shrink-0 space-y-0.5 px-2.5 pb-2">
        {!collapsed && <div className="px-2.5 pb-1 pt-2 text-2xs font-medium uppercase tracking-wider text-subtle">Workspace</div>}
        {collapsed && <div className="mx-auto my-1.5 h-px w-5 bg-border" />}
        {NAV.map((n) => (
          <NavItem key={n.to} icon={n.icon} label={n.label} to={n.to} collapsed={collapsed} active={route.section === n.to.slice(1)} onClick={onNavigate} />
        ))}
      </nav>

      {/* Conversations */}
      <div ref={listRef} className={cn("min-h-0 flex-1 overflow-y-auto px-2.5 pb-2", collapsed && "invisible")} aria-hidden={collapsed}>
        <div className="px-2.5 pb-1 pt-2 text-2xs font-medium uppercase tracking-wider text-subtle">{query ? "Results" : "Recent"}</div>
        {groups.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center text-xs text-subtle">
            <MessageSquare size={18} aria-hidden />
            {query ? "No conversations match your search." : "No conversations yet. Start a new chat."}
          </div>
        )}
        <AnimatePresence initial={false}>
          {groups.map((g) => (
            <div key={g.label} className="mb-2">
              <div className="px-2.5 pb-0.5 pt-1.5 text-[11px] text-subtle">{g.label}</div>
              <div className="space-y-px">
                <AnimatePresence initial={false}>
                  {g.items.map((c) => (
                    <ConversationRow
                      key={c.id}
                      c={c}
                      active={activeChatId === c.id}
                      onOpen={() => onNavigate?.()}
                      onMenu={(p) => setCtx({ id: c.id, ...p })}
                      items={itemsFor(c)}
                      editing={editing === c.id}
                      setEditing={(v) => setEditing(v ? c.id : null)}
                    />
                  ))}
                </AnimatePresence>
              </div>
            </div>
          ))}
        </AnimatePresence>
      </div>

      {/* Footer */}
      <div className={cn("safe-bottom shrink-0 space-y-0.5 border-t border-border p-2.5", collapsed && "flex flex-col items-start")}>
        <NavItem icon={Settings} label="Settings" to="/settings" collapsed={collapsed} active={route.section === "settings"} onClick={onNavigate} />
        <div className={cn("flex items-center gap-2 pt-1", collapsed ? "flex-col" : "px-1")}>
          <div className={cn("flex min-w-0 flex-1 items-center gap-2.5", collapsed && "flex-none")}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-text" aria-hidden>
              {(settings.displayName || "Y")[0].toUpperCase()}
            </span>
            {!collapsed && (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-medium">{settings.displayName}</span>
                <span className="block truncate text-2xs text-subtle">Local workspace</span>
              </span>
            )}
          </div>
          <ThemeToggle side={collapsed ? "right" : "top"} align={collapsed ? "start" : "end"} />
        </div>
      </div>

      <ContextMenu point={ctx ? { x: ctx.x, y: ctx.y } : null} items={ctxConv ? itemsFor(ctxConv) : []} onClose={() => setCtx(null)} />
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && doDelete(toDelete)}
        title="Delete conversation?"
        description={toDelete ? `"${toDelete.title}" will be permanently removed from this device.` : ""}
        confirmLabel="Delete"
        danger
      />
    </div>
  );
}
