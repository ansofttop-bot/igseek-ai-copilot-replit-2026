import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMarkdown } from "../src/components/workspace/AssistantMarkdown";
import { cleanAssistantMarkdown } from "../src/lib/assistant-markdown";

const render = (content: string, streaming = false) => renderToStaticMarkup(createElement(AssistantMarkdown, { content, streaming }));

test("the shared reply renderer produces real Russian headings, strong, emphasis, lists, links and code", () => {
  const html = render("##Заголовок\n\n** важно** и *курсив*\n\n- первый\n- второй\n\n1. один\n2. два\n\n[ссылка](https://example.com)\n\n\`x ** 2\`\n\n~~~js\nconst n = 2 ** 3;\n~~~");
  assert.match(html, /<h2>Заголовок<\/h2>/);
  assert.match(html, /<strong>важно<\/strong>/);
  assert.match(html, /<em>курсив<\/em>/);
  assert.match(html, /<ul>[\s\S]*<li>первый<\/li>/);
  assert.match(html, /<ol>[\s\S]*<li>один<\/li>/);
  assert.match(html, /href="https:\/\/example.com"[^>]*rel="noopener noreferrer"/);
  assert.match(html, /<code>x \*\* 2<\/code>/);
  assert.match(html, /<pre><code class="language-js">const n = 2 \*\* 3;/);
  assert.doesNotMatch(html, /##Заголовок|\*\* важно/);
});

test("streamed punctuation stays formatted and code syntax remains intact", () => {
  assert.equal(cleanAssistantMarkdown("##", { streaming: true }), "");
  assert.match(render("Слово **важное", true), /<strong>важное<\/strong>/);
  assert.doesNotMatch(render("Слово **", true), /\*\*/);
  assert.equal(cleanAssistantMarkdown("\`x ** 2\`"), "\`x ** 2\`");
  assert.equal(cleanAssistantMarkdown("~~~~md\n~~~\n##Без пробела\n~~~~"), "~~~~md\n~~~\n##Без пробела\n~~~~");
  assert.equal(cleanAssistantMarkdown("** жирный**; **выделен **"), "**жирный**; **выделен**");
});

test("untrusted model HTML, javascript URLs and remote image loads are never rendered", () => {
  const html = render("<script>alert(1)</script>\n\n<svg onload='alert(1)'></svg>\n\n[bad](javascript:alert%281%29)\n\n![tracker](https://example.com/pixel.png)");
  assert.doesNotMatch(html, /<script|<svg|javascript:|<img|onload=/i);
  assert.match(html, /href="https:\/\/example.com\/pixel.png"/);
  assert.match(html, /tracker<\/a>/);
});

test("completed malformed model formatting renders without raw strong delimiters",()=>{
  const html=render("**Links:**1\n\n**Готово");
  assert.match(html, /<strong>Links:<\/strong> 1/);
  assert.match(html, /<strong>Готово<\/strong>/);
  assert.doesNotMatch(html, /\*\*/);
});
