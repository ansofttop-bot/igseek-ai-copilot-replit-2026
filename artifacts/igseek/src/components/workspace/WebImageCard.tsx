import { useState, useRef } from "react";
import { Image as ImageIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { WorkspaceState } from "@/components/workspace/WorkspaceState";
import { safePhotoUrl } from "@/lib/photo-relevance";

export type WebImagePayload = {
  id: string;
  query: string;
  caption?: string;
  unavailable?: boolean;
  images: Array<{
    title: string;
    url: string;
    thumbnail?: string;
    source?: string;
  }>;
};
type Props = { payload: WebImagePayload; t: (key: string) => string };
function isWebUrl(url: string) { return /^https?:\/\//i.test(url); }
function PhotoTile({ img, t, onOpen }: { img: WebImagePayload["images"][number]; t: Props["t"]; onOpen: (el: HTMLButtonElement) => void }) {
  const [src, setSrc] = useState(safePhotoUrl(img.thumbnail) ? img.thumbnail : img.url);
  const [failed, setFailed] = useState(false);
  return <button type="button" aria-label={img.title || t("View image")} onClick={(event) => onOpen(event.currentTarget)} className="group relative overflow-hidden rounded-xl border border-border bg-surface aspect-video">
    {failed ? <span className="grid h-full place-items-center p-2 text-xs text-muted-foreground">{t("Image unavailable")}</span> : <img src={src} alt={img.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => { if (src !== img.url) setSrc(img.url); else setFailed(true); }}/>}
    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/75 p-2 text-start"><span className="block truncate text-xs text-white">{img.title}</span>{img.source && <span className="block truncate text-[10px] text-white/85">{img.source}</span>}</span>
  </button>;
}
export function WebImageCard({ payload, t }: Props) {
  const [selected, setSelected] = useState<WebImagePayload["images"][number] | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewSrc,setPreviewSrc]=useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const images = Array.isArray(payload.images) ? payload.images.filter(img=>img && safePhotoUrl(img.url)) : [];
  if (!images.length) return <section className="rounded-xl border border-border p-3 text-sm">
    <p>{payload.unavailable ? t("Image search unavailable") : t("No images found")} · {payload.query}</p>
    <a className="mt-2 inline-block text-brand underline" target="_blank" rel="noopener noreferrer"
      href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(payload.query)}`}>{t("Open image search")}</a>
  </section>;
  return <section className="ig-ux-image-card w-full min-w-0 rounded-xl border border-border bg-surface p-3">
    <h3 className="flex items-center gap-2 text-xs font-medium mb-3"><ImageIcon size={15} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 break-words">{payload.caption || t("Images for:") + " " + payload.query}</span></h3>
    <div className={images.length === 1 ? "grid gap-2" : "grid grid-cols-2 gap-2"}>
      {images.slice(0,4).map((img,i) => <PhotoTile key={img.url+":"+i} img={img} t={t} onOpen={(el) => { trigger.current=el; setPreviewFailed(false); setPreviewSrc(img.url); setSelected(img); }}/>)}
    </div>
    <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
      <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={(event) => { if (trigger.current?.isConnected) { event.preventDefault(); trigger.current.focus(); } }}>
        <DialogTitle className="pe-8">{selected?.title || t("View image")}</DialogTitle>
        <DialogDescription>{selected?.source || t("Images")}</DialogDescription>
        {selected && (previewFailed ? <WorkspaceState kind="error" title={t("Image unavailable")} actionLabel={t("Try again")} onAction={() => {setPreviewFailed(false);setPreviewSrc(selected.url);}}/> : <img src={previewSrc||selected.url} referrerPolicy="no-referrer" alt={selected.title || t("View image")} className="max-h-[70dvh] max-w-full mx-auto object-contain rounded-xl" onError={() => {if(safePhotoUrl(selected.thumbnail)&&selected.thumbnail!==previewSrc)setPreviewSrc(selected.thumbnail);else setPreviewFailed(true);}}/>)}
        {selected && isWebUrl(selected.url) && <a className="underline text-sm" href={selected.url} target="_blank" rel="noopener noreferrer">{t("Open image")}</a>}
      </DialogContent>
    </Dialog>
  </section>;
}
