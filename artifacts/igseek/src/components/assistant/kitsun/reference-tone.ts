/** Theme tone for the supplied Kitsun reference, never a new texture.
 * Default dark is the identity operation. Light lowers the cream highlights a
 * little, while chromatic accents tint the existing luminance into soft hues.
 * Alpha and the underlying spatial detail are preserved, including all fur.
 */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

export function referenceToneMatrix(isDark: boolean, accent: string, accentId = "default"): string | null {
  const match = /^#([0-9a-f]{6})$/i.exec(accent);
  const rgb = match ? [0,2,4].map(i=>parseInt(match[1].slice(i,i+2),16)/255) : [1,1,1];
  const max = Math.max(...rgb), min = Math.min(...rgb);
  const saturation = max > 0 ? (max-min)/max : 0;
  const chromatic = max-min > 0.085 && saturation > 0.14;
  const monochrome = !chromatic && accentId !== "default" && Boolean(match);
  if (isDark && !chromatic && !monochrome) return null;
  // Preserve the contour against white; keep the material softly creamy.
  const lightScale = isDark ? [1,1,1] : [.91,.895,.88];
  // Normalize the accent hue, but never turn the portrait into a flat neon
  // silhouette. A small luma blend keeps dark eyes dark and retains shading.
  const tint = chromatic ? Math.min(.60, .46 + .14*saturation) : monochrome ? .42 : 0;
  const pastel = monochrome ? [.96,.96,.96] : rgb.map(value=>.56+.44*(max ? value/max : 1));
  const rows = lightScale.flatMap((scale,channel)=>[
    ...LUMA.map((weight,col)=>scale*((channel===col ? 1-tint : 0)+tint*pastel[channel]*weight)),
    0,0,
  ]);
  return [...rows,0,0,0,1,0].map(x=>Number(x.toFixed(7))).join(" ");
}
