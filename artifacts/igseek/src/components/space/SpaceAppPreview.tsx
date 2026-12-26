import { useMemo } from "react";
import { isSpaceRasterDataUrl } from "../../lib/space-client";

const TAGS = new Set("div section main header footer aside article nav span p h1 h2 h3 h4 h5 h6 strong b em i u s small mark sub sup code pre blockquote ul ol li dl dt dd table thead tbody tfoot tr th td caption colgroup col hr br figure figcaption details summary label input textarea select option button progress meter img".split(" "));
const DROP_SUBTREE = new Set("script iframe frame frameset object embed svg math video audio picture source track link meta base template noscript canvas portal style".split(" "));
const ATTRIBUTES = new Set(["class","id","title","alt","width","height","colspan","rowspan","placeholder","value","type","min","max","step","open","checked","selected","dir","lang"]);

/** A visual inspection only: public HTML never executes, even inside its sandbox.
 * Use an inert template to parse (no resource requests during parsing) and rebuild
 * only approved HTML elements. No links, forms, scripts, navigations or network. */
export function buildSpaceStaticPreview(html: string): string {
  const head = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'none\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; frame-src \'none\'; child-src \'none\'; font-src \'none\'; media-src \'none\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'; navigate-to \'none\'"><meta name="referrer" content="no-referrer">';
  if (typeof document === "undefined" || html.length > 163_840) return head + "</head><body></body></html>";
  const template = document.createElement("template");
  template.innerHTML = html;
  const container = document.createElement("div");
  let nodes = 0;
  // CSP is the primary resource boundary; also remove common URL-loading CSS.
  const safeStyle = (text: string) => text.replace(/@import\s+[^;]*(?:;|$)/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none").replace(/<\/style/gi, "");
  const styles = [...template.content.querySelectorAll("style")].slice(0, 20).map(node => safeStyle(node.textContent || "")).join("\n").slice(0, 80_000);
  function append(source: Node, destination: Node, depth = 0) {
    if (++nodes > 6_000 || depth > 80) return;
    if (source.nodeType === Node.TEXT_NODE) {
      destination.appendChild(document.createTextNode(source.textContent || ""));
      return;
    }
    if (source.nodeType !== Node.ELEMENT_NODE) return;
    const element = source as Element;
    if (element.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
    const sourceTag = element.tagName.toLowerCase();
    if (DROP_SUBTREE.has(sourceTag)) return;
    const tag = sourceTag === "a" ? "span" : sourceTag === "form" ? "div" : sourceTag;
    if (!TAGS.has(tag)) {
      for (const child of element.childNodes) append(child, destination, depth + 1);
      return;
    }
    const clean = document.createElement(tag);
    for (const attribute of element.attributes) {
      const key = attribute.name.toLowerCase();
      if (ATTRIBUTES.has(key)) clean.setAttribute(key, attribute.value.slice(0, 512));
      else if (key === "style") clean.setAttribute("style", safeStyle(attribute.value.slice(0, 8_000)));
    }
    // Only bounded raster images are displayed. All src/srcset other than this
    // are omitted, so even images cannot make network requests.
    if (tag === "img" && isSpaceRasterDataUrl(element.getAttribute("src"))) clean.setAttribute("src", element.getAttribute("src")!);
    if (["button","input","textarea","select"].includes(tag)) clean.setAttribute("disabled", "");
    for (const child of element.childNodes) append(child, clean, depth + 1);
    destination.appendChild(clean);
  }
  for (const child of template.content.childNodes) append(child, container);
  return head + "<style>html{background:#fff;color:#161616;font-family:system-ui,sans-serif;}body{overflow:auto;overflow-wrap:anywhere;}" + styles + "</style></head><body>" + container.innerHTML + "</body></html>";
}

export function SpaceAppPreview({html, title}: {html: string; title: string}) {
  const preview = useMemo(() => buildSpaceStaticPreview(html), [html]);
  return <iframe className="ig-space-app-preview" data-space-app-preview title={title} srcDoc={preview}
    sandbox="" referrerPolicy="no-referrer" loading="lazy" />;
}
