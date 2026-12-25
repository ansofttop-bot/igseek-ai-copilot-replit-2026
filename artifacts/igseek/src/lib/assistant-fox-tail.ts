/** Finite tail gesture for the Assistant's original portrait. Both clips
 * start and settle on that theme's ring-free ear-blink-still poster.
 * The owning Assistant component decides whether motion is permitted. */
export function tailClip(isDark: boolean): { src: string; durationMs: number } {
  return {
    src: isDark ? '/fox/assistant-tail-sway.mp4' : '/fox/assistant-tail-sway-light.mp4',
    durationMs: 1800,
  };
}
