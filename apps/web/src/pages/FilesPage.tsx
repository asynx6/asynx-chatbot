import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Copy, Download, File as FileIcon, FileCode, FileImage, FileSpreadsheet, FileText, Folder, LayoutGrid, List, MessageSquare, MoreHorizontal, Pencil, Search, Trash2, Upload, UploadCloud, type LucideIcon } from "lucide-react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, EmptyState, Field, Input, Progress, Segmented } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { ContextMenu, DropdownMenu, type MenuItem } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import { CodeBlock } from "@/components/chat/CodeBlock";
import { Markdown } from "@/components/chat/Markdown";
import { useWorkspace, uid } from "@/lib/workspace";
import { useChat } from "@/lib/chat";
import { download, formatBytes, timeAgo } from "@/lib/format";
import { navigate } from "@/lib/router";
import { fadeUp, stagger } from "@/lib/motion";
import { useCopy } from "@/lib/hooks";
import type { WorkFile } from "@/lib/types";

const ext = (n: string) => n.split(".").pop()?.toLowerCase() ?? "";
function iconFor(f: WorkFile): LucideIcon {
  const e = ext(f.name);
  if (f.type.startsWith("image/")) return FileImage;
  if (["js", "jsx", "ts", "tsx", "json", "py", "css", "html", "sh", "yml", "yaml", "sql"].includes(e)) return FileCode;
  if (["csv", "xlsx"].includes(e)) return FileSpreadsheet;
  if (["md", "txt", "log"].includes(e)) return FileText;
  return FileIcon;
}

function Preview({ file, onClose }: { file: WorkFile | null; onClose: () => void }) {
  const { copy, copied } = useCopy();
  const { toast } = useToast();
  const chat = useChat();
  if (!file) return <Dialog open={false} onClose={onClose} title="" />;
  const e = ext(file.name);
  const ask = () => {
    const id = chat.create();
    navigate(`/chat/${id}`);
    chat.send(id, `Summarize "${file.name}" and point out anything notable.`, [{ id: uid("att"), name: file.name, size: file.size, kind: "file", text: file.content }]);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={file.name}
      description={`${formatBytes(file.size)} · ${file.type || "unknown type"} · modified ${timeAgo(file.modified)}`}
      size="xl"
      footer={
        <>
          {file.content !== undefined && <Button icon={Copy} onClick={() => (copy(file.content ?? ""), toast({ title: copied ? "Copied" : "Contents copied" }))}>Copy</Button>}
          <Button icon={Download} onClick={() => (file.content !== undefined ? download(file.name, file.content, file.type) : file.url && window.open(file.url))}>Download</Button>
          <Button variant="primary" icon={MessageSquare} onClick={ask} disabled={file.content === undefined}>Ask about this file</Button>
        </>
      }
    >
      <div className="pt-1">
        {file.url && <img src={file.url} alt={file.name} className="mx-auto max-h-[60dvh] rounded-lg border border-border object-contain" />}
        {file.content !== undefined && (e === "md" ? <div className="rounded-lg border border-border bg-surface-2 p-4"><Markdown>{file.content}</Markdown></div> : <CodeBlock code={file.content || "(empty file)"} lang={e} className="my-0" />)}
        {file.content === undefined && !file.url && <EmptyState icon={FileIcon} title="No preview available" description="This file type can't be previewed in the browser." />}
      </div>
    </Dialog>
  );
}

export function FilesPage() {
  const { files, addFiles, removeFile, renameFile } = useWorkspace();
  const { toast } = useToast();
  const [view, setView] = useState<"list" | "grid">("list");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<WorkFile | null>(null);
  const [del, setDel] = useState<WorkFile | null>(null);
  const [ren, setRen] = useState<WorkFile | null>(null);
  const [name, setName] = useState("");
  const [drag, setDrag] = useState(false);
  const [ctx, setCtx] = useState<{ f: WorkFile; x: number; y: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const list = useMemo(() => files.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.modified - a.modified), [files, q]);
  const total = files.reduce((n, f) => n + f.size, 0);

  const menu = (f: WorkFile): MenuItem[] => [
    { label: "Preview", icon: FileText, onSelect: () => setOpen(f) },
    { label: "Download", icon: Download, disabled: f.content === undefined && !f.url, onSelect: () => (f.content !== undefined ? download(f.name, f.content, f.type) : f.url && window.open(f.url)) },
    { label: "Rename", icon: Pencil, onSelect: () => (setName(f.name), setRen(f)) },
    { type: "separator" },
    { label: "Delete", icon: Trash2, danger: true, onSelect: () => setDel(f) },
  ];

  const onFiles = (fl: FileList | File[]) => {
    const arr = Array.from(fl);
    if (!arr.length) return;
    addFiles(arr);
    toast({ title: `Uploading ${arr.length} file${arr.length > 1 ? "s" : ""}` });
  };

  const Row = ({ f }: { f: WorkFile }) => {
    const Icon = iconFor(f);
    const up = f.uploading !== undefined;
    return (
      <div onContextMenu={(e) => { e.preventDefault(); setCtx({ f, x: e.clientX, y: e.clientY }); }} className="group relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2">
        <button onClick={() => !up && setOpen(f)} disabled={up} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Open ${f.name}`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-active text-muted"><Icon size={16} strokeWidth={1.75} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{f.name}</span>
            {up ? <Progress value={f.uploading!} className="mt-1.5 max-w-[240px]" /> : <span className="block text-xs text-subtle sm:hidden">{formatBytes(f.size)} · {timeAgo(f.modified)}</span>}
          </span>
        </button>
        <span className="hidden w-20 shrink-0 text-right text-xs text-subtle sm:block">{up ? `${f.uploading}%` : formatBytes(f.size)}</span>
        <span className="hidden w-24 shrink-0 text-right text-xs text-subtle md:block">{timeAgo(f.modified)}</span>
        {!up && <DropdownMenu items={menu(f)} align="end"><IconButton icon={MoreHorizontal} label={`Options for ${f.name}`} size="sm" tooltip={false} /></DropdownMenu>}
        {up && <span className="w-7" />}
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Files" subtitle={`${files.length} files · ${formatBytes(total)}`} actions={<Button variant="primary" icon={Upload} onClick={() => input.current?.click()}>Upload</Button>} />
      <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && onFiles(e.target.files), (e.target.value = ""))} />
      <div
        className="relative min-h-0 flex-1 overflow-y-auto"
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
      >
        <PageBody className="min-h-full">
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <div className="min-w-[200px] flex-1 sm:max-w-xs"><Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" aria-label="Search files" /></div>
            <Badge icon={Folder}>/workspace</Badge>
            <div className="ml-auto"><Segmented value={view} onChange={setView} iconOnly options={[{ value: "list", label: "List view", icon: List }, { value: "grid", label: "Grid view", icon: LayoutGrid }]} /></div>
          </div>
          {list.length === 0 ? (
            <EmptyState icon={UploadCloud} title={q ? "No matching files" : "No files yet"} description="Drop files anywhere on this page, or use the Upload button." action={!q && <Button variant="primary" icon={Upload} onClick={() => input.current?.click()}>Upload files</Button>} />
          ) : view === "list" ? (
            <div className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="hidden items-center gap-3 border-b border-border bg-surface-2 px-4 py-2 text-xs font-medium text-subtle sm:flex"><span className="flex-1">Name</span><span className="w-20 text-right">Size</span><span className="hidden w-24 text-right md:block">Modified</span><span className="w-7" /></div>
              <ul className="divide-y divide-border">
                <AnimatePresence initial={false}>
                  {list.map((f) => (
                    <motion.li key={f.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}><Row f={f} /></motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          ) : (
            <motion.div variants={stagger(0.025)} initial="hidden" animate="show" key="grid" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((f) => {
                const Icon = iconFor(f);
                const up = f.uploading !== undefined;
                return (
                  <motion.div key={f.id} variants={fadeUp} onContextMenu={(e) => { e.preventDefault(); setCtx({ f, x: e.clientX, y: e.clientY }); }} className="group relative overflow-hidden rounded-xl border border-border bg-surface shadow-xs transition-colors hover:border-border-strong">
                    <button onClick={() => !up && setOpen(f)} disabled={up} className="block w-full text-left" aria-label={`Open ${f.name}`}>
                      <div className="flex aspect-[4/3] items-center justify-center bg-surface-2">
                        {f.url ? <img src={f.url} alt="" className="h-full w-full object-cover" /> : f.content !== undefined ? <pre className="h-full w-full overflow-hidden p-3 font-mono text-[10px] leading-4 text-subtle">{f.content.slice(0, 260)}</pre> : <Icon size={28} strokeWidth={1.5} className="text-subtle" aria-hidden />}
                      </div>
                      <div className="p-3">
                        <div className="flex items-center gap-1.5"><Icon size={13} className="shrink-0 text-muted" aria-hidden /><span className="truncate text-[13px] font-medium">{f.name}</span></div>
                        {up ? <Progress value={f.uploading!} className="mt-2" /> : <div className="mt-0.5 text-xs text-subtle">{formatBytes(f.size)} · {timeAgo(f.modified)}</div>}
                      </div>
                    </button>
                    {!up && <div className="absolute right-1.5 top-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100"><DropdownMenu items={menu(f)} align="end"><IconButton icon={MoreHorizontal} label={`Options for ${f.name}`} size="sm" variant="secondary" tooltip={false} /></DropdownMenu></div>}
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </PageBody>
        <AnimatePresence>
          {drag && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none absolute inset-3 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-soft backdrop-blur-[1px]">
              <div className="flex items-center gap-2 text-sm font-medium text-accent-text"><UploadCloud size={18} aria-hidden /> Drop to upload</div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <Preview file={open} onClose={() => setOpen(null)} />
      <ContextMenu point={ctx ? { x: ctx.x, y: ctx.y } : null} items={ctx ? menu(ctx.f) : []} onClose={() => setCtx(null)} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => (del && removeFile(del.id), toast({ title: "File deleted" }))} title="Delete file?" description={del ? `"${del.name}" will be removed from the workspace.` : ""} confirmLabel="Delete" danger />
      <Dialog open={!!ren} onClose={() => setRen(null)} title="Rename file" size="sm" footer={<><Button variant="ghost" onClick={() => setRen(null)}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={() => (ren && renameFile(ren.id, name.trim()), setRen(null))}>Rename</Button></>}>
        <form className="pt-1" onSubmit={(e) => (e.preventDefault(), ren && name.trim() && (renameFile(ren.id, name.trim()), setRen(null)))}><Field label="File name"><Input data-autofocus value={name} onChange={(e) => setName(e.target.value)} /></Field></form>
      </Dialog>
    </>
  );
}
