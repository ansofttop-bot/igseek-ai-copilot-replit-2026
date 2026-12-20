import { useState, useSyncExternalStore } from "react";

const motionQuery = typeof window !== "undefined" ? window.matchMedia?.("(prefers-reduced-motion: reduce)") : null;
const prefersStill = () => motionQuery?.matches ?? true;
const stillOnServer = () => true;
function watchMotion(notify: () => void) {
  motionQuery?.addEventListener?.("change", notify);
  return () => motionQuery?.removeEventListener?.("change", notify);
}

/** Shared by the Assistant mascot and its small activity indicator. A static
 * preference must not start a video download or require hiding a playing video. */
export function FoxMedia({ src, className, filter }: { src: string; className: string; filter: string }) {
  const reducedMotion = useSyncExternalStore(watchMotion, prefersStill, stillOnServer);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const poster = "/fox/fox-logo.png";
  if (reducedMotion || failedSrc === src) {
    return <img src={poster} alt="" className={className} style={{ filter }} />;
  }
  return (
    <video
      key={src}
      src={src}
      poster={poster}
      className={className}
      style={{ filter }}
      autoPlay
      loop
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      onError={() => setFailedSrc(src)}
    />
  );
}
