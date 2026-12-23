import { memo, useMemo } from "react";
import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import css from "highlight.js/lib/languages/css";
import xml from "highlight.js/lib/languages/xml";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import markdown from "highlight.js/lib/languages/markdown";
import go from "highlight.js/lib/languages/go";
import rust from "highlight.js/lib/languages/rust";
import { Check, Copy } from "lucide-react";
import { useCopy } from "@/lib/hooks";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("json", json);
hljs.registerLanguage("css", css);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("go", go);
hljs.registerLanguage("rust", rust);

const alias: Record<string, string> = { ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", sh: "bash", shell: "bash", zsh: "bash", html: "xml", py: "python", yml: "yaml", md: "markdown" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function highlight(code: string, lang?: string): string {
  const l = lang ? alias[lang] ?? lang : undefined;
  try {
    if (l && hljs.getLanguage(l)) return hljs.highlight(code, { language: l, ignoreIllegals: true }).value;
  } catch {
    /* fall through */
  }
  return esc(code);
}

export const CodeBlock = memo(function CodeBlock({ code, lang, className }: { code: string; lang?: string; className?: string }) {
  const { copied, copy } = useCopy();
  const { t } = useI18n();
  const html = useMemo(() => highlight(code, lang), [code, lang]);
  const label = lang ?? "text";
  return (
    <div className={cn("code-block group/code my-4 overflow-hidden rounded-lg border border-border bg-code", className)}>
      <div className="flex h-9 items-center justify-between border-b border-border bg-code-head pl-3.5 pr-1.5">
        <span className="font-mono text-xs text-muted">{label}</span>
        <button
          onClick={() => copy(code)}
          aria-label={copied ? t.common.copied : t.common.copyCode}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          {copied ? <Check size={13} className="text-success" aria-hidden /> : <Copy size={13} aria-hidden />}
          {copied ? t.common.copied : t.common.copy}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-3.5 font-mono text-[13px] leading-[1.65]">
        <code className="hljs !bg-transparent" dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
});
