/*!
 * Rim displacement adapted from Xenit (Mehmet), liquid-glass-skill (MIT):
 * https://github.com/xenitV1/liquid-glass-skill/blob/main/assets/refraction.js
 *
 * Copyright (c) 2026 Xenit (Mehmet)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const REFRACTION = "--seek-glass-refraction";
let nextFilter = 0;

// Other engines can parse url() but don't apply an SVG filter to a live backdrop.
function supportsBackdropRefraction(): boolean {
  const agent = navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } };
  const chromium = agent.userAgentData?.brands.some(({ brand }) => brand === "Chromium")
    || /\bChrome\/\d+/.test(agent.userAgent);
  return Boolean(chromium && window.CSS?.supports("backdrop-filter", "url(#filter) blur(1px)"));
}

function displacementMap(width: number, height: number, radius: number, rim: number): string | undefined {
  // One sample per CSS pixel at normal composer sizes. Bound cost on very large displays.
  const resolution = Math.min(1, 960 / width, 320 / height);
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.max(1, Math.round(width * resolution));
  const h = canvas.height = Math.max(1, Math.round(height * resolution));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(w, h);
  const dx = width / w, dy = height / h;
  const halfWidth = width / 2, halfHeight = height / 2;
  for (let y = 0, i = 0; y < h; y++) {
    const py = (y + 0.5) * dy - halfHeight;
    const qy = Math.abs(py) - (halfHeight - radius);
    for (let x = 0; x < w; x++, i += 4) {
      const px = (x + 0.5) * dx - halfWidth;
      const qx = Math.abs(px) - (halfWidth - radius);
      const corner = qx > 0 && qy > 0;
      const length = corner ? Math.sqrt(qx * qx + qy * qy) : 0;
      const inside = radius - (corner ? length : Math.max(qx, qy));
      let red = 128, green = 128;
      if (inside >= -1 && inside < rim) {
        const t = 1 - Math.max(0, inside) / rim;
        const shift = Math.pow(t * t * (3 - 2 * t), 1.6) * 127;
        // RGB encodes the rounded outline's inward normal: red moves X, green Y.
        red -= Math.sign(px) * (corner ? qx / length : Number(qx > qy)) * shift;
        green -= Math.sign(py) * (corner ? qy / length : Number(qy >= qx)) * shift;
      }
      image.data[i] = red;
      image.data[i + 1] = green;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

/** Install only while this composer is mounted; the CSS owns every fallback. */
export function bindLiquidGlassRim(form: HTMLFormElement): (() => void) | undefined {
  if (!supportsBackdropRefraction() || typeof ResizeObserver !== "function") return;

  const preferences = [
    window.matchMedia("(prefers-reduced-transparency: reduce)"),
    window.matchMedia("(prefers-contrast: more)"),
    window.matchMedia("(forced-colors: active)"),
  ];
  const id = `seek-glass-rim-${++nextFilter}`;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
  const defs = document.createElementNS(SVG_NS, "defs");
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = id;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");

  const map = document.createElementNS(SVG_NS, "feImage");
  map.setAttribute("result", "rim");
  map.setAttribute("preserveAspectRatio", "none");
  const displace = document.createElementNS(SVG_NS, "feDisplacementMap");
  displace.setAttribute("in", "SourceGraphic");
  displace.setAttribute("in2", "rim");
  displace.setAttribute("xChannelSelector", "R");
  displace.setAttribute("yChannelSelector", "G");
  filter.append(map, displace);
  defs.append(filter);
  svg.append(defs);

  let dimensions = "";
  const disable = () => {
    dimensions = "";
    form.style.removeProperty(REFRACTION);
    map.removeAttribute("href");
    svg.remove();
  };
  const update = () => {
    if (preferences.some((query) => query.matches)) {
      disable();
      return;
    }
    const box = form.getBoundingClientRect();
    const width = Math.round(box.width), height = Math.round(box.height);
    if (width < 30 || height < 30) {
      disable();
      return;
    }
    const corner = parseFloat(window.getComputedStyle(form).borderTopLeftRadius) || 0;
    const radius = Math.min(corner, width / 2, height / 2);
    const key = `${width}:${height}:${Math.round(radius)}`;
    if (key === dimensions) return;
    const rim = Math.min(16, Math.max(10, radius * 0.55));
    const data = displacementMap(width, height, radius, rim);
    if (!data) return;
    dimensions = key;
    for (const [name, value] of [["width", width], ["height", height]] as const) {
      filter.setAttribute(name, String(value));
      map.setAttribute(name, String(value));
    }
    map.setAttribute("href", data);
    displace.setAttribute("scale", String(rim * 1.75));
    if (!svg.isConnected) document.body.append(svg);
    form.style.setProperty(REFRACTION, `url("#${id}")`);
  };

  const resize = new ResizeObserver(update);
  // Changed shape at the end of the existing compact/expanded transition.
  const shapeSettled = (event: TransitionEvent) => {
    if (event.target === form && event.propertyName === "border-top-left-radius") update();
  };
  form.addEventListener("transitionend", shapeSettled);
  for (const query of preferences) query.addEventListener("change", update);
  resize.observe(form, { box: "border-box" });
  return () => {
    resize.disconnect();
    form.removeEventListener("transitionend", shapeSettled);
    for (const query of preferences) query.removeEventListener("change", update);
    disable();
  };
}
