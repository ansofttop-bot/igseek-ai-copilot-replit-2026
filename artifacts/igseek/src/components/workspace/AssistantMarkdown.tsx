import React, { createContext, memo, useContext, useLayoutEffect, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { paintStreamTail, type InkTail } from "../../lib/stream-ink";
import { cleanAssistantMarkdown } from "../../lib/assistant-markdown";
import { CopyableMarkdownTable } from "./CopyableMarkdownTable";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];
const safeWebUrl = (value: unknown) => typeof value === "string" && /^https?:\/\//i.test(value);
// Keep the DOM identical in bare and wrapped views. Only the terminal prose
// block gets a ref; code, tables, custom renderers and old blocks stay untouched.
const TailContext = createContext<{ end: number; ref: React.RefObject<HTMLElement | null> } | null>(null);
type ProseProps = React.HTMLAttributes<HTMLElement> & {
  node?: { tagName: string; position?: { end: { offset?: number } } };
};
function ProseBlock({ node, children, ...props }: ProseProps) {
  const tail = useContext(TailContext);
  const ref = tail && node?.position?.end.offset === tail.end ? tail.ref : undefined;
  return React.createElement(node?.tagName ?? "p", { ...props, ref }, children);
}
const safeComponents: Components = {
  p: ProseBlock, li: ProseBlock, h1: ProseBlock, h2: ProseBlock, h3: ProseBlock,
  h4: ProseBlock, h5: ProseBlock, h6: ProseBlock,
  a({ href, children }) {
    // Model output must never execute a URL or trigger navigation without a click.
    return safeWebUrl(href) ? <a href={href} target="_blank" rel="noopener noreferrer" className="break-all">{children}</a> : <span>{children}</span>;
  },
  img({ src, alt }) {
    // Images from a model cannot fetch external resources automatically. Use the existing verified image cards instead.
    return safeWebUrl(src) ? <a href={src} target="_blank" rel="noopener noreferrer" className="underline break-all">{alt || src}</a> : <span>{alt || ""}</span>;
  },
  table: CopyableMarkdownTable,
};

/** One safe Markdown pipeline for AI replies in the chat, Assistant and Engine. */
export const AssistantMarkdown = memo(function AssistantMarkdown({
  content, streaming = false, bare = false, components,
}: { content: string; streaming?: boolean; bare?: boolean; components?: Components }) {
  const lastBlock = useRef<HTMLElement>(null);
  const prior = useRef<InkTail | null>(null);
  useLayoutEffect(() => {
    prior.current = streaming
      ? paintStreamTail(lastBlock.current, content, prior.current) : null;
  }, [streaming, content]);
  const source = cleanAssistantMarkdown(content, { streaming });
  const markdown = <TailContext.Provider value={streaming ? {end: source.trimEnd().length, ref: lastBlock} : null}><ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} skipHtml
    components={components ? { ...safeComponents, ...components } : safeComponents}>
    {source}
  </ReactMarkdown></TailContext.Provider>;
  return bare ? markdown : <div className="prose prose-sm dark:prose-invert max-w-none min-w-0 break-words [overflow-wrap:anywhere] prose-p:leading-relaxed prose-headings:font-semibold prose-a:text-brand">{markdown}</div>;
});
