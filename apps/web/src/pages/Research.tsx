import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Conversation } from "../../../../packages/shared/src";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import { useModelChoice } from "@/lib/model";
import { startRun } from "@/lib/runs";
import { ModelDialog } from "@/components/chat/ModelDialog";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Controls";

/** Starts an agent run that can only use the web tools, so sources and citations are real. */
export function Research({ webSearch }: { webSearch: boolean }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const choice = useModelChoice();
  const { provider, model } = choice;
  const [question, setQuestion] = useState("");
  const [failure, setFailure] = useState<string | null>(null);

  const go = async () => {
    if (!question.trim() || !provider || !model) return;
    setFailure(null);
    try {
      const conversation = await api<Conversation>("/api/conversations", "POST", {});
      await api(`/api/conversations/${conversation.id}`, "PATCH", { instructions: t.research.instructions });
      void startRun(conversation.id, { providerId: provider.id, model, mode: "agent", policy: "ask", content: question.trim() })
        .then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }));
      await navigate(`/c/${conversation.id}`);
    } catch (e) {
      setFailure(error(e));
    }
  };

  return (
    <>
      <PageHeader title={t.nav.research} actions={<Badge tone={webSearch ? "success" : "warning"}>{webSearch ? t.settings.configured : t.research.noSearch}</Badge>} />
      <PageBody>
        <div className="mx-auto max-w-2xl pt-6 text-center">
          <h2 className="text-xl font-semibold tracking-tight">{t.research.title}</h2>
          <p className="mt-1 text-[13px] text-muted">{webSearch ? t.research.intro : t.research.introNoSearch}</p>
          <form className="mt-5 flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5 shadow-md focus-within:border-accent" onSubmit={(e) => { e.preventDefault(); void go(); }}>
            <Search size={17} className="ml-2.5 shrink-0 text-subtle" aria-hidden />
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t.research.placeholder} aria-label={t.research.placeholder}
              className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            <Button type="submit" variant="primary" iconRight={ArrowRight} disabled={!question.trim() || !provider || !model}>{t.research.start}</Button>
          </form>
          <div className="mt-2 flex justify-center"><ModelDialog choice={choice} onError={(e) => setFailure(error(e))} /></div>
          {failure && <p role="alert" className="mt-2 text-[13px] text-danger">{failure}</p>}
        </div>
      </PageBody>
    </>
  );
}
