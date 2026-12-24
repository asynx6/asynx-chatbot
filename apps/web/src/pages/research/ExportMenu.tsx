import { useState } from "react";
import { Download, FileDown, FileText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";

/** Downloads the report as Markdown or PDF through the API (cookie-authenticated). */
export function ExportMenu({ id }: { id: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const save = async (format: "md" | "pdf") => {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/research/${id}/export?format=${format}`, { credentials: "include", headers: { "x-requested-with": "asynxchat" } });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `research.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Could not export the report", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenu
      align="end"
      items={[
        { label: "Markdown (.md)", icon: FileText, onSelect: () => void save("md") },
        { label: "PDF", icon: FileDown, onSelect: () => void save("pdf") },
      ]}
    >
      <Button icon={Download} disabled={busy}>Export</Button>
    </DropdownMenu>
  );
}
