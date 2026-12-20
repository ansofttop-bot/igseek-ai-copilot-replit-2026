/** Browsers using resize-content already move the workspace with the IME.
 * Only override CSS viewport units while the visual viewport is occluded. */
export function keyboardBounds(
  layoutHeight: number, height: number, offsetTop: number, scale: number,
  editing: boolean, tracking: boolean, restingGap = 0,
): { height: number; top: number } | null {
  const gap = layoutHeight - height;
  if (scale !== 1 || height <= 0 || (!editing && !tracking) || gap <= restingGap + 1) return null;
  return { height: Math.round(height), top: Math.round(Math.max(0, Math.min(gap, offsetTop))) };
}
