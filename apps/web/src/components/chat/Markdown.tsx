import { memo, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

const components: Components = {
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const m = /language-([\w-]+)/.exec(className ?? "");
    const text = String(children).replace(/\n$/, "");
    if (m || text.includes("\n")) return <CodeBlock code={text} lang={m?.[1]} />;
    return <code>{children}</code>;
  },
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-border bg-surface">
      <table>{children}</table>
    </div>
  ),
};

export const Markdown = memo(function Markdown({ children, onCitation }: { children: string; onCitation?: (n: number) => void }) {
  const withCitations = useMemo<Components>(() => ({
    ...components,
    a: ({ href, children }) => {
      const cited = href?.startsWith("#cite-") ? Number(href.slice(6)) : NaN;
      if (onCitation && Number.isFinite(cited)) {
        return (
          <button type="button" onClick={() => onCitation(cited)} className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-active px-1 align-middle text-[10px] font-medium text-accent-text hover:bg-accent-soft" aria-label={`Show the quote for source ${cited}`}>
            {children}
          </button>
        );
      }
      return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
    },
  }), [onCitation]);
  return (
    <div className="prose-asynx">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={withCitations}>
        {children}
      </ReactMarkdown>
    </div>
  );
});
