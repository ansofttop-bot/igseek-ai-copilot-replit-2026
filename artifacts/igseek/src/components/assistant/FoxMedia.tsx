import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const motionQuery = typeof window !== "undefined" ? window.matchMedia?.("(prefers-reduced-motion: reduce)") : null;
const prefersStill = () => motionQuery?.matches ?? true;
const stillOnServer = () => true;
function watchMotion(notify: () => void) {
  motionQuery?.addEventListener?.("change", notify);
  return () => motionQuery?.removeEventListener?.("change", notify);
}

export function useFoxReducedMotion() {
  return useSyncExternalStore(watchMotion, prefersStill, stillOnServer);
}

/** Shared by the Assistant mascot and its small activity indicator. A static
 * preference must not start a video download or require hiding a playing video. */
export function FoxMedia({
  src,
  className,
  filter,
  reactionSrc,
  reactOnTap,
}: {
  src: string;
  className: string;
  filter: string;
  reactionSrc?: string;
  reactOnTap?: boolean;
}) {
  const reducedMotion = useFoxReducedMotion();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [reactingSrc, setReactingSrc] = useState<string | null>(null);
  const reaction = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = reaction.current;
    if (!video) return;
    if (reducedMotion || !reactOnTap) {
      video.pause();
      if (video.readyState > 0) video.currentTime = 0;
      setReactingSrc(null);
      return;
    }
    void video.play().catch(() => setReactingSrc(null));
    return () => video.pause();
  }, [reactionSrc, reactOnTap, reducedMotion]);

  const poster = "/fox/fox-logo.png";
  const primary = reducedMotion || failedSrc === src ? (
    <img src={poster} alt="" className={className} style={{ filter }} />
  ) : (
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
  if (!reactionSrc) return primary;

  // Keep the live activity clip running and show the reaction only once it
  // has decoded a frame. If playback is blocked, the physical bounce remains.
  return (
    <span className="ig-fox-motion" data-reacting={!reducedMotion && reactOnTap && reactingSrc === reactionSrc}>
      {primary}
      {!reducedMotion && (
        <video
          key={reactionSrc}
          ref={reaction}
          src={reactionSrc}
          className={className + " ig-fox-reaction"}
          style={{ filter }}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onPlaying={() => reactOnTap && setReactingSrc(reactionSrc)}
          onError={() => setReactingSrc(null)}
        />
      )}
    </span>
  );
}
