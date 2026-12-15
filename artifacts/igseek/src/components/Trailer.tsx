import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useLang, useT } from "@/lib/i18n";

const base = import.meta.env.BASE_URL;

export function TrailerShowcase() {
  const t = useT();
  const ru = useLang() === "ru";
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const pauseHidden = () => {
      if (document.hidden) player.pause();
    };
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) player.pause();
          });
    observer?.observe(player);
    document.addEventListener("visibilitychange", pauseHidden);
    return () => {
      player.pause();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", pauseHidden);
    };
  }, []);

  const play = async () => {
    const player = video.current;
    if (!player) return;
    if (failed) player.load();
    setFailed(false);
    try {
      await player.play();
    } catch (error) {
      if ((error as Error).name !== "AbortError") setFailed(true);
    }
  };

  return (
    <section className="relative mx-auto w-full max-w-5xl" aria-label={t("Welcome · trailer")}>
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#09090b] text-white">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div aria-hidden className="flex gap-1.5">
            {["#ff5f57", "#febc2e", "#28c840"].map((color) => (
              <span key={color} className="size-2.5 rounded-full" style={{ background: color }} />
            ))}
          </div>
          <span className="font-mono text-[11px] uppercase tracking-[.18em] text-white/75">
            IGseek / {ru ? "Орбиты" : "Orbits"}
          </span>
          <span className="font-mono text-xs text-white/75">0:24</span>
        </div>
        <div className="relative aspect-video bg-black">
          <video
            ref={video}
            className="h-full w-full object-contain"
            preload="none"
            playsInline
            aria-label={t("Welcome · trailer")}
            controls={started}
            poster={base + "igseek-orbits.webp"}
            src={base + "igseek-orbits.mp4"}
            onPlaying={() => {
              setStarted(true);
              setFailed(false);
            }}
            onEnded={() => setStarted(false)}
            onError={() => {
              setFailed(true);
              setStarted(false);
            }}
          />
          {!started && (
            <button
              type="button"
              className="absolute inset-0 grid place-items-center bg-black/10 focus-visible:outline-2 focus-visible:-outline-offset-4"
              onClick={play}
              aria-label={failed ? t("Try again") : t("Play")}
            >
              <span className="flex items-center gap-2 rounded-full bg-white px-5 py-4 font-medium text-black shadow-xl transition-transform hover:scale-105 motion-reduce:transition-none">
                <Play size={22} fill="currentColor" />
                {failed && t("Try again")}
              </span>
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-muted-foreground" role={failed ? "alert" : undefined}>
        {failed
          ? ru
            ? "Не удалось воспроизвести видео."
            : "Video playback failed."
          : ru
            ? "От идеи выставки в чате до приглашения в календаре."
            : "From an exhibition idea to opening night. In Russian."}
      </p>
    </section>
  );
}

export function TrailerDialog() {
  const ru = useLang() === "ru";
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button">{ru ? "Смотреть трейлер" : "Watch trailer"}</button>
      </DialogTrigger>
      <DialogContent
        overlayClassName="z-[119]"
        className="z-[120] max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl overflow-y-auto rounded-2xl p-3 sm:p-5"
      >
        <DialogTitle className="pe-8">{ru ? "Трейлер IGseek" : "IGseek trailer"}</DialogTitle>
        <DialogDescription className="sr-only">Chat · Wave · Engine · Assistant</DialogDescription>
        <TrailerShowcase />
      </DialogContent>
    </Dialog>
  );
}
