import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLang, useT } from "@/lib/i18n";

export function CameraCapture({
  initial,
  close,
  attach,
  nativeCapture,
}: {
  initial: Promise<MediaStream>;
  close: () => void;
  attach: (file: File) => void;
  nativeCapture: () => void;
}) {
  const ru = useLang() === "ru";
  const t = useT();
  // Radix mounts its portal after the dialog component's first effect.
  const [player, setPlayer] = useState<HTMLVideoElement | null>(null);
  const [request, setRequest] = useState(initial);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [front, setFront] = useState(false);
  const [saving, setSaving] = useState(false);
  const onClose = useRef(close);
  onClose.current = close;

  useEffect(() => {
    let disposed = false;
    if (!player) return;
    const release = () => {
      const current = player.srcObject as MediaStream | null;
      current?.getTracks().forEach((track) => track.stop());
      player.srcObject = null;
    };
    const hide = () => {
      if (document.hidden) {
        release();
        onClose.current();
      }
    };
    document.addEventListener("visibilitychange", hide);
    request
      .then((stream) => {
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.getVideoTracks().forEach((track) => {
          track.onended = () => {
            if (!disposed) {
              setReady(false);
              setFailed(true);
            }
          };
        });
        player.srcObject = stream;
        return player.play();
      })
      .catch(() => {
        if (!disposed) {
          release();
          setFailed(true);
        }
      });
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", hide);
      release();
    };
  }, [player, request]);

  const restart = (selfie: boolean) => {
    (player?.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
    setFront(selfie);
    setReady(false);
    setFailed(false);
    setRequest(openCamera(selfie));
  };
  const capture = () => {
    if (!player?.videoWidth || !ready || saving) return;
    const canvas = document.createElement("canvas");
    canvas.width = player.videoWidth;
    canvas.height = player.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setFailed(true);
      return;
    }
    context.drawImage(player, 0, 0);
    setSaving(true);
    canvas.toBlob(
      (blob) => {
        if (!player.isConnected) return;
        setSaving(false);
        if (!blob) {
          setFailed(true);
          return;
        }
        attach(new File([blob], "IGseek-" + Date.now() + ".jpg", { type: "image/jpeg" }));
        close();
      },
      "image/jpeg",
      0.91,
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent data-tool-window=""
        overlayClassName="z-[119]"
        className="z-[120] max-h-[92dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl p-4"
      >
        <DialogTitle>{t("Camera")}</DialogTitle>
        <DialogDescription>
          {ru
            ? "Снимок будет прикреплён к черновику сообщения."
            : "Your photo will be attached to the message draft."}
        </DialogDescription>
        <video
          ref={setPlayer}
          muted
          playsInline
          onPlaying={() => setReady(true)}
          className={failed ? "hidden" : "max-h-[50dvh] w-full rounded-xl bg-black object-contain"}
        />
        {failed && (
          <p role="alert" className="text-sm">
            {ru
              ? "Камера недоступна. Проверьте разрешения сайта и приложения или используйте системную камеру."
              : "Check site and app camera permissions or use the system camera."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {failed ? (
            <button className="rounded-xl border px-3 py-2" onClick={() => restart(front)}>
              {t("Try again")}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!ready || saving}
                onClick={capture}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                <Camera size={18} />
                {ru ? "Снять" : "Take photo"}
              </button>
              <button
                className="rounded-xl border px-3 py-2"
                disabled={!ready || saving}
                onClick={() => restart(!front)}
                aria-label={ru ? "Сменить камеру" : "Switch camera"}
              >
                <RefreshCw size={18} />
              </button>
            </>
          )}
          <button
            className="rounded-xl border px-3 py-2 text-sm"
            disabled={saving}
            onClick={() => {
              close();
              nativeCapture();
            }}
          >
            {ru ? "Системная камера" : "System camera"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export async function openCamera(front = false) {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: front ? "user" : "environment" }, width: { ideal: 1920 } },
    audio: false,
  });
}
