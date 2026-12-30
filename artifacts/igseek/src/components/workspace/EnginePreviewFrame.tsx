import { useEffect, useMemo, useRef } from "react";
import { buildEnginePreviewHtml } from "@/lib/engine-preview";
import { addEnginePreviewPicker, ENGINE_PICKER_CHANNEL, readEnginePreviewSelection, type EnginePreviewSelection } from "@/lib/engine-visual-edit";

// Keep the preview on an opaque origin. Its selected DOM metadata is untrusted.
export default function EnginePreviewFrame({ files, title, picking=false, onSelection, onCancel, onReady }: {
  files: Record<string,string>; title: string; picking?: boolean;
  onSelection?: (selection: EnginePreviewSelection) => void; onCancel?: () => void; onReady?: () => void;
}) {
  const frame=useRef<HTMLIFrameElement>(null);
  const token=useMemo(()=>crypto.randomUUID(),[files]);
  const html=useMemo(()=>addEnginePreviewPicker(buildEnginePreviewHtml(files),token),[files,token]);
  const handlers=useRef({onSelection,onCancel,onReady,picking});
  handlers.current={onSelection,onCancel,onReady,picking};
  const sendMode=()=>frame.current?.contentWindow?.postMessage({channel:ENGINE_PICKER_CHANNEL,token,kind:"mode",active:handlers.current.picking},"*");
  useEffect(()=>{
    const onMessage=(e:MessageEvent)=>{
      if(e.source!==frame.current?.contentWindow||e.origin!=="null")return;
      const data=e.data;
      if(!data||data.channel!==ENGINE_PICKER_CHANNEL||data.token!==token)return;
      if(data.kind==="ready"){handlers.current.onReady?.();return;}
      if(!handlers.current.picking)return;
      if(data.kind==="cancel"){handlers.current.onCancel?.();return;}
      if(data.kind==="selection"){
        const selection=readEnginePreviewSelection(data.selection);
        if(selection)handlers.current.onSelection?.(selection);
      }
    };
    window.addEventListener("message",onMessage);
    sendMode();
    return()=>window.removeEventListener("message",onMessage);
  },[token,picking]);
  return <iframe ref={frame} title={title} srcDoc={html} sandbox="allow-scripts allow-forms"
    referrerPolicy="no-referrer" onLoad={sendMode} className="ig-linear-preview-frame h-full w-full border-0" />;
}
