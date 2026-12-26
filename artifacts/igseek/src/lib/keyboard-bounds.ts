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

/** Unitless blend for keyboard-only chrome. A partial frame must not switch
 * a 150px avatar straight to 44px (or back after the user presses Send). */
export function keyboardCompactness(layoutHeight: number, height: number, restingGap = 0): number {
  const hidden = Math.max(0, layoutHeight - height - restingGap);
  return Math.min(1, hidden / 180);
}
