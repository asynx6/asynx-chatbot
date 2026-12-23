import { useEffect, useState } from "react";
import { Download, FileText, Film, Music } from "lucide-react";
import { request } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { SentFile } from "@/lib/types";

/** Types a browser can show inline. Anything else is offered as a plain download. */
const PREVIEW: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
};

const baseName = (p: string) => p.split("/").pop() || p;
const mimeOf = (p: string) => PREVIEW[p.split(".").pop()?.toLowerCase() ?? ""];

function FileCard({ file }: { file: SentFile }) {
  const [url, setUrl] = useState<string>();
  const [missing, setMissing] = useState(false);
  const name = baseName(file.name);
  const mime = mimeOf(file.name);
  const kind = mime?.split("/")[0];

  useEffect(() => {
    let alive = true;
    let objectUrl: string | undefined;
    void request(`/api/files/raw?name=${encodeURIComponent(file.name)}`)
      .then((r) => r.blob())
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(mime && blob.type !== mime ? new Blob([blob], { type: mime }) : blob);
        setUrl(objectUrl);
      })
      .catch(() => alive && setMissing(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.name, mime]);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      {url && kind === "image" && <img src={url} alt={name} className="block max-h-72 w-auto max-w-full" />}
      {url && kind === "video" && <video src={url} controls className="block max-h-72 w-full bg-black" />}
      {url && kind === "audio" && <audio src={url} controls className="block w-full px-3 pt-2" />}
      <div className="flex items-center gap-2.5 px-3 py-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-active text-muted">
          {kind === "video" ? <Film size={15} aria-hidden /> : kind === "audio" ? <Music size={15} aria-hidden /> : <FileText size={15} aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{name}</span>
          <span className="block text-2xs text-subtle">{missing ? "No longer in the workspace" : formatBytes(file.size)}</span>
        </span>
        {url && (
          <a href={url} download={name} aria-label={`Download ${name}`} className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg">
            <Download size={15} aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}

/** Files the assistant sent to the chat with send_file. */
export function SentFiles({ files }: { files: SentFile[] }) {
  return (
    <div className="mt-3 flex max-w-md flex-col gap-2">
      {files.map((f) => (
        <FileCard key={f.name} file={f} />
      ))}
    </div>
  );
}
