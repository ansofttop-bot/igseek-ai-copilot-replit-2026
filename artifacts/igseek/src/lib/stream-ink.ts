// Paint only text actually appended to the live Markdown. Native highlights
// don't insert spans, reflow ligatures/RTL, affect copy, or delay rendering.
const tones = ["ig-ink-a", "ig-ink-b", "ig-ink-c", "ig-ink-d"] as const;
const tick = 36;
const buckets = tones.map(() => new Set<StaticRange>());
let frameTimer: ReturnType<typeof setTimeout> | null = null;

function draw() {
  for (let i = 0; i < tones.length; i++) {
    if (buckets[i].size) {
      CSS.highlights.set(tones[i], new Highlight(...buckets[i]));
    } else {
      CSS.highlights.delete(tones[i]);
    }
  }
}

function advance() {
  frameTimer = null;
  for (let i = tones.length - 1; i > 0; i--) buckets[i] = buckets[i - 1];
  buckets[0] = new Set();
  draw();
  if (buckets.some(b => b.size)) frameTimer = setTimeout(advance, tick);
}

function ink(node: Text, start: number) {
  // Statics keep their offsets if React replaces node.data on the next SSE
  // delta. Live Ranges would collapse to the beginning of the paragraph.
  if (buckets[0].size >= 32) return;
  const range = new StaticRange({startContainer: node, startOffset: start,
    endContainer: node, endOffset: node.length});
  buckets[0].add(range);
  CSS.highlights.set(tones[0], new Highlight(...buckets[0]));
  if (frameTimer === null) frameTimer = setTimeout(advance, tick);
}

const prose = new Set(["P","H1","H2","H3","H4","H5","H6","UL","OL","LI","BLOCKQUOTE","EM","STRONG","DEL","A"]);
// Follow only the end of real prose; never crawl tables, custom code renderers,
// equations, or tool cards. Trailing Markdown format whitespace is not text.
function lastProseText(element: Element | null): Text | null {
  let n: Node | null = element;
  for (let depth = 0; n && depth < 24; depth++) {
    if (n.nodeType === 3) return n as Text;
    if (!prose.has(n.nodeName)) return null;
    n = n.lastChild;
    while (n?.nodeType === 3 && !/\S/.test((n as Text).data)) n = n.previousSibling;
  }
  return null;
}

export type InkTail = { node: Text | null; text: string; source: string };
export function paintStreamTail(last: Element | null, source: string, before: InkTail | null): InkTail | null {
  if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined" ||
      typeof StaticRange === "undefined" || document.hidden ||
      !matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)").matches)
    return null;
  const node = lastProseText(last);
  const text = node?.data ?? "";
  if (node && before && source.length > before.source.length && source.startsWith(before.source)) {
    const delta = source.slice(before.source.length);
    // A reparse may have turned old delimiters into emphasis, etc. Do not
    // tint any prior text on a replacement or on restoration of a live reply.
    const start = node === before.node && text.startsWith(before.text) ? before.text.length :
      text.length <= delta.length && delta.includes(text) ? 0 : text.length;
    if (start < text.length && text.length - start <= 1000) ink(node, start);
  }
  return {node, text, source};
}
