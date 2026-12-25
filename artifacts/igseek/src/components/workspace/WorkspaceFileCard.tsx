import { Download, FileText, Share } from "lucide-react";
import { toast } from "sonner";
import { isApkRuntime } from "@/lib/app-runtime";
import { downloadBrowserBlob } from "@/lib/download-browser-file";
import type { Artifact } from "@/lib/artifact-payload";
import { workspaceFileBlob } from "@/lib/workspace-file-client";

export function WorkspaceFileCard({artifact,owner,ru}:{artifact:Artifact;owner?:string|null;ru:boolean}) {
  const blob=workspaceFileBlob(artifact,owner);
  const apk=isApkRuntime();
  const unavailable=ru?"Файл недоступен в этой вкладке. Попросите создать его снова.":"This file is no longer available in this tab. Ask to generate it again.";
  const apple=typeof navigator!=="undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1));
  let shareable:File | undefined;
  if(blob && (apple || apk) && typeof navigator.share==="function" && typeof navigator.canShare==="function") {
    try {const f=new File([blob],artifact.title,{type:"text/plain"});if(navigator.canShare({files:[f]})) shareable=f;} catch { /* use download */ }
  }
  const action="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted";
  return <div data-testid="workspace-file-card" className="flex flex-wrap items-center gap-3 rounded-[18px] border border-border bg-surface p-3">
    <FileText size={20} aria-hidden="true" className="text-brand"/>
    <div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{artifact.title}</p>
      <p className="text-xs text-muted-foreground">{artifact.title.split(".").at(-1)?.toUpperCase()} · {Number(artifact.byteLength).toLocaleString(ru?"ru":"en")} {ru?"байт":"bytes"}</p>
      <p className="mt-1 text-xs text-muted-foreground">{!blob?unavailable:apk && !shareable
        ? (ru?"Этот APK не умеет сохранять вложения. Откройте IGseek в браузере и создайте файл там.":"This APK cannot save attachments. Open IGseek in your browser and generate the file there.")
        : (ru?"Сохраните файл до перезагрузки страницы.":"Save the file before reloading this page.")}</p>
    </div>
    {blob && !apk && <button type="button" className={action} onClick={()=>{
      const current=workspaceFileBlob(artifact,owner); if(!current){toast.error(unavailable);return;}
      try {downloadBrowserBlob(artifact.title,current);} catch {toast.error(ru?"Не удалось скачать файл":"File download failed");}
    }}><Download size={15}/>{ru?"Скачать файл":"Download file"}</button>}
    {shareable && <button type="button" className={action} onClick={()=>{
      if(!workspaceFileBlob(artifact,owner)){toast.error(unavailable);return;}
      // Use the real click's activation. The user chooses Save to Files or an app.
      void navigator.share({files:[shareable!]}).catch(e=>{if(e?.name!=="AbortError")toast.error(ru?"Не удалось открыть меню сохранения":"Could not open the share sheet");});
    }}><Share size={15}/>{ru?"Поделиться…":"Share…"}</button>}
  </div>;
}
