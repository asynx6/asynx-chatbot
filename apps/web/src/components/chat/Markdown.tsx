import { isValidElement, memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

const link = (href: string | undefined, children: React.ReactNode) =>
  <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

/** Raw HTML in model output is not rendered. Remote images become links to avoid tracking requests. */
const components: Components = {
  pre: ({ children }) => {
    if (!isValidElement<{ className?: string; children?: unknown }>(children)) return <pre>{children}</pre>;
    const { className, children: code } = children.props;
    return <CodeBlock code={String(code ?? "").replace(/\n$/, "")} lang={/language-([\w-]+)/.exec(className ?? "")?.[1]} />;
  },
  a: ({ href, children }) => link(href, children),
  img: ({ src, alt }) => link(typeof src === "string" ? src : undefined, alt || String(src)),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-border bg-surface"><table>{children}</table></div>
  ),
};

export const Markdown = memo(function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-asynx">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{children}</ReactMarkdown>
    </div>
  );
});
