/** A finite ear gesture using the Assistant's original two background plates.
 * The owning portrait handles reduced motion, theme filters, and playback.
 * No preloading or work is performed by importing this module. */
export function earsClip(isDark: boolean): { src: string; durationMs: number } {
  return {
    src: isDark ? "/fox/assistant-ears-dark.mp4" : "/fox/assistant-ears-light.mp4",
    durationMs: 2400,
  };
}
