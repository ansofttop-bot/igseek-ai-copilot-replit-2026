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
  // Supersample the curved edge. The center stays optically neutral.
  const resolution = Math.min(2, 720 / width, 240 / height);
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
        const shift = (1 - Math.sqrt(1 - t * t)) * 127;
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

/** One lens per distinct shape. A single SVG sits outside the interactive DOM. */
function makeLens(width: number, height: number) {
  const radius = Math.min(width, height) / 2;
  const rim = Math.min(10, radius * .44);
  const data = displacementMap(width, height, radius, rim);
  if (!data) return;
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = `seek-glass-rim-${++nextFilter}`;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  const map = document.createElementNS(SVG_NS, "feImage");
  map.setAttribute("result", "rim");
  map.setAttribute("preserveAspectRatio", "none");
  for (const [name, value] of [["width", width], ["height", height]] as const) {
    filter.setAttribute(name, String(value));
    map.setAttribute(name, String(value));
  }
  map.setAttribute("href", data);
  const displace = document.createElementNS(SVG_NS, "feDisplacementMap");
  displace.setAttribute("in", "SourceGraphic");
  displace.setAttribute("in2", "rim");
  displace.setAttribute("xChannelSelector", "R");
  displace.setAttribute("yChannelSelector", "G");
  displace.setAttribute("scale", String(rim * 1.65));
  filter.append(map, displace);
  return filter;
}

/** Only observe the two button rows, never the chat stream or the whole form's backdrop. */
export function bindLiquidGlassRim(chat: HTMLElement) {
  const header = chat.querySelector<HTMLElement>(":scope > .seek-head");
  const form = chat.querySelector<HTMLFormElement>("form.seek-compose");
  if (!header || !form) return;
  const reduceTransparency = window.matchMedia("(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
  const filters = new Map<string, SVGFilterElement>();
  const refract = supportsBackdropRefraction();
  const buttons = new Set<HTMLButtonElement>();
  const refresh = () => {
    const used = new Set<string>();
    for (const button of buttons) {
      // Layout size excludes the press transform. Never rebuild a map on pointer movement.
      const width = button.offsetWidth, height = button.offsetHeight;
      if (reduceTransparency.matches || !refract || width < 24 || height < 24) {
        button.style.removeProperty(REFRACTION);
        continue;
      }
      const key = width + "x" + height;
      let filter = filters.get(key);
      if (!filter) {
        filter = makeLens(width, height);
        if (!filter) continue;
        filters.set(key, filter);
        svg.append(filter);
      }
      used.add(key);
      button.style.setProperty(REFRACTION, `url("#${filter.id}")`);
    }
    for (const [key, filter] of filters) {
      if (!used.has(key)) { filter.remove(); filters.delete(key); }
    }
    if (!used.size) svg.remove();
    else if (!svg.isConnected) document.body.append(svg);
  };
  const size = typeof ResizeObserver === "function" ? new ResizeObserver(refresh) : null;
  const reflect = (event: PointerEvent) => {
    if (reduceTransparency.matches || motion.matches) return;
    const target = event.currentTarget as HTMLButtonElement;
    const rect = target.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    target.style.setProperty("--glass-x", (12 + x * 76) + "%");
    target.style.setProperty("--glass-y", (5 + y * 75) + "%");
  };
  function reset(this: HTMLButtonElement) {
    this.style.removeProperty("--glass-x");
    this.style.removeProperty("--glass-y");
  }
  const detach = (button: HTMLButtonElement) => {
    size?.unobserve(button);
    button.removeEventListener("pointermove", reflect);
    button.removeEventListener("pointerdown", reflect);
    button.removeEventListener("pointerleave", reset);
    button.removeEventListener("pointercancel", reset);
    reset.call(button);
    button.style.removeProperty(REFRACTION);
    buttons.delete(button);
  };
  const sync = () => {
    for (const button of buttons) if (!chat.contains(button)) detach(button);
    const controls = [
      ...header.querySelectorAll<HTMLButtonElement>(":scope > button, .seek-actions > button"),
      ...form.querySelectorAll<HTMLButtonElement>(":scope > :is(.seek-plus, .seek-mic, .seek-expand, .seek-model)"),
    ];
    for (const button of controls) {
      if (buttons.has(button)) continue;
      buttons.add(button);
      size?.observe(button, { box: "border-box" });
      button.addEventListener("pointermove", reflect, { passive: true });
      button.addEventListener("pointerdown", reflect, { passive: true });
      button.addEventListener("pointerleave", reset);
      button.addEventListener("pointercancel", reset);
    }
    refresh();
  };
  const changes = new MutationObserver(sync);
  changes.observe(form, { childList: true });
  const actions = header.querySelector(".seek-actions");
  if (actions) changes.observe(actions, { childList: true });
  reduceTransparency.addEventListener("change", refresh);
  sync();
  return () => {
    changes.disconnect();
    size?.disconnect();
    reduceTransparency.removeEventListener("change", refresh);
    buttons.forEach(detach);
    svg.remove();
  };
}
