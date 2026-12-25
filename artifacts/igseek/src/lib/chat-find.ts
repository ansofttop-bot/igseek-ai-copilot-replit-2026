// Only rendered user/assistant reply bodies are eligible. Never enumerate app state,
// message metadata, attachment URLs, tool activity, reasoning, or variant history.
const ignore = "button,input,textarea,select,script,style,[hidden],.hidden,.sr-only,.katex-mathml,[role=status],[aria-hidden=true]:not(.katex-html)";
const blocks = /^(ADDRESS|ARTICLE|BLOCKQUOTE|BR|DIV|H[1-6]|LI|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/;
function visibleBody(node: Node, parts: string[]) {
  if (node.nodeType === 3) { parts.push(node.textContent || ""); return; }
  if (!(node instanceof Element) || node.matches(ignore)) return;
  const block = blocks.test(node.tagName);
  if (block) parts.push(" ");
  node.childNodes.forEach(child => visibleBody(child, parts));
  if (block) parts.push(" ");
}

export const foldChatFind = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();

export function indexChatFeed(scope: HTMLElement) {
  const entries: { el: HTMLElement; text: string }[] = [];
  for (const el of scope.querySelectorAll<HTMLElement>(".seek-feed > [data-role]")) {
    const role = el.dataset.role;
    if (role !== "user" && role !== "assistant") continue;
    const roots = el.querySelectorAll(role === "user" ? ".seek-bubble > [data-folded]" : ".seek-answer > :not(.ig-analysis) > .prose");
    const parts: string[] = [];
    for (const root of roots) { visibleBody(root, parts); parts.push(" "); }
    const text = foldChatFind(parts.join(""));
    if (text) entries.push({ el, text });
  }
  return entries;
}
