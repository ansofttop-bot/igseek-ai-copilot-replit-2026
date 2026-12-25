import React, { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { cleanAssistantMarkdown } from "../../lib/assistant-markdown";
import { CopyableMarkdownTable } from "./CopyableMarkdownTable";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];
const safeWebUrl = (value: unknown) => typeof value === "string" && /^https?:\/\//i.test(value);
const safeComponents: Components = {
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
  const markdown = <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} skipHtml
    components={components ? { ...safeComponents, ...components } : safeComponents}>
    {cleanAssistantMarkdown(content, { streaming })}
  </ReactMarkdown>;
  return bare ? markdown : <div className="prose prose-sm dark:prose-invert max-w-none min-w-0 break-words [overflow-wrap:anywhere] prose-p:leading-relaxed prose-headings:font-semibold prose-a:text-brand">{markdown}</div>;
});
