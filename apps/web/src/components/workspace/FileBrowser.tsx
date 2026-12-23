import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, File, FileCode, FileImage, FileText, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { FileEntry } from "../../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api, imageSource } from "@/lib/api";
import { toBase64 } from "@/lib/files";
import { downloadUrl, formatBytes, timeAgo } from "@/lib/format";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState, Input, Spinner, Textarea } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { useAction } from "./useAction";

interface Open { path: string; content: string; binary: boolean; image: boolean; truncated?: boolean }

function Preview({ src, alt }: { src: string; alt: string }) {
  const image = useQuery({ queryKey: ["image", src], queryFn: () => imageSource(src), gcTime: 0 });
  return image.data ? <img src={image.data} alt={alt} className="max-h-[60dvh] self-center rounded-lg border border-border object-contain" /> : <Spinner />;
}

const iconFor = (path: string) =>
  /\.(png|jpe?g|gif|webp|svg)$/i.test(path) ? FileImage
    : /\.(m?[jt]sx?|json|py|sh|css|html|ya?ml|sql|go|rs)$/i.test(path) ? FileCode
    : /\.(md|txt|log|csv|pdf|docx)$/i.test(path) ? FileText : File;

export function FileBrowser({ conversationId, version = 0, locked = false }: { conversationId: string; version?: number; locked?: boolean }) {
  const { t, error, language } = useI18n();
  const base = `/api/conversations/${conversationId}`;
  const query = useQuery({ queryKey: ["files", conversationId, version], queryFn: () => api<FileEntry[]>(`${base}/files`) });
  const { failure, attempt } = useAction();
  const [open, setOpen] = useState<Open | null>(null);
  const [newPath, setNewPath] = useState("");
  const [deleting, setDeleting] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const url = (path: string) => `path=${encodeURIComponent(path)}`;

  const show = (path: string) => attempt(async () => {
    const data = await api<Omit<Open, "path">>(`${base}/file?${url(path)}`);
    setOpen({ path, ...data });
  });
  const put = async (path: string, content: string, encoding: "utf8" | "base64" = "utf8") => {
    await api(`${base}/file`, "PUT", { path, content, encoding });
    await query.refetch();
  };
  const alert = failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>;

  if (open) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <IconButton icon={ArrowLeft} label={t.common.close} onClick={() => setOpen(null)} />
          <code className="min-w-0 flex-1 truncate font-mono text-xs">{open.path}</code>
        </div>
        {open.image ? <Preview src={`${base}/raw?${url(open.path)}`} alt={open.path} />
          : open.binary && open.content ? <>
              <p className="text-xs text-muted">{t.workspace.extracted}{open.truncated && ` ${t.workspace.truncated}`}</p>
              <pre className="document m-0 max-h-[55dvh] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-code p-3 font-mono text-xs">{open.content}</pre>
            </>
          : open.binary ? <p className="text-[13px] text-muted">{t.workspace.binary}</p>
          : <Textarea aria-label={open.path} spellCheck={false} value={open.content} className="min-h-[45dvh] font-mono !text-xs"
              onChange={(e) => setOpen({ ...open, content: e.target.value })} />}
        <div className="flex flex-wrap gap-2">
          {!open.binary && <Button variant="primary" disabled={locked} onClick={() => void attempt(() => put(open.path, open.content))}>{t.common.save}</Button>}
          <Button icon={Download} onClick={() => downloadUrl(`${base}/raw?${url(open.path)}`, open.path.split("/").pop())}>{t.common.download}</Button>
          <Button variant="danger" icon={Trash2} disabled={locked} onClick={() => setDeleting(true)}>{t.common.delete}</Button>
        </div>
        {alert}
        <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} danger title={t.common.delete} description={t.workspace.confirmDeleteFile(open.path)} confirmLabel={t.common.delete}
          onConfirm={() => void attempt(async () => { await api(`${base}/file?${url(open.path)}`, "DELETE"); setOpen(null); await query.refetch(); })} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button icon={Upload} disabled={locked} onClick={() => picker.current?.click()}>{t.workspace.upload}</Button>
        <input ref={picker} type="file" multiple hidden disabled={locked} onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void attempt(async () => { for (const file of files) await put(file.name, await toBase64(file), "base64"); });
        }} />
        <form className="flex min-w-[220px] flex-1 gap-2" onSubmit={(e) => {
          e.preventDefault();
          const path = newPath.trim();
          if (!path) return;
          void attempt(async () => {
            if (query.data?.some((f) => f.path === path)) return show(path); // never blank an existing file
            await put(path, "");
            setNewPath("");
            setOpen({ path, content: "", binary: false, image: false });
          });
        }}>
          <Input aria-label={t.workspace.newFile} placeholder={t.workspace.pathPlaceholder} value={newPath} onChange={(e) => setNewPath(e.target.value)} />
          <IconButton type="submit" icon={Plus} label={t.common.create} variant="secondary" size="lg" disabled={locked} />
        </form>
      </div>
      {alert}
      {query.isPending && <Spinner />}
      {query.error && <p className="text-[13px] text-danger">{error(query.error)}</p>}
      {query.data?.length === 0 && <EmptyState icon={File} title={t.workspace.noFiles} className="py-10" />}
      {Boolean(query.data?.length) && (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {query.data?.map((file) => {
            const Icon = iconFor(file.path);
            return (
              <li key={file.path}>
                <button type="button" onClick={() => void show(file.path)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2">
                  <Icon size={16} className="shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{file.path}</span>
                  <span className="shrink-0 text-xs text-subtle max-sm:hidden">{timeAgo(file.modifiedAt, language)}</span>
                  <span className="shrink-0 text-xs text-subtle">{formatBytes(file.size)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
