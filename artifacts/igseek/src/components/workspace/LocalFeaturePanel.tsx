import { lazy, Suspense, useEffect, useRef } from "react";
import type { LocalFeature } from "@/lib/local-feature-intent";
import type { CanonSource } from "@/lib/canon";

const CanonPanel = lazy(()=>import("./CanonPanel"));
const TwinPanel = lazy(()=>import("./TwinPanel").then(m=>({default:m.TwinPanel})));
export function LocalFeaturePanel({tool, en, scopeId, owner, sources, initialRequest, onClose}:{
  tool:LocalFeature; en:boolean; scopeId:string; owner?:string|null; sources?:readonly CanonSource[];
  initialRequest?:string; onClose:()=>void;
}) {
  const host=useRef<HTMLElement>(null);
  useEffect(()=>{
    host.current?.focus({preventScroll:true});
    host.current?.scrollIntoView?.({block:"start",behavior:"auto"});
  },[]);
  return <section ref={host} tabIndex={-1} aria-label={"IGseek "+(tool==="twin"?"Twin":"Canon")}
    data-igseek-local-tool={tool} className="mx-auto my-2 w-full min-w-0 max-w-3xl px-2 outline-none"
    onPaste={e=>{e.stopPropagation();if(e.clipboardData.files.length)e.preventDefault();}}
    onDragOver={e=>{e.stopPropagation();if(e.dataTransfer.types.includes("Files"))e.preventDefault();}}
    onDrop={e=>{e.stopPropagation();if(e.dataTransfer.files.length)e.preventDefault();}}>
    <Suspense fallback={<p role="status">{en?"Opening tool…":"Открываем инструмент…"}</p>}>
      {tool==="twin"? <TwinPanel isEn={en} onClose={onClose}/> :
        <CanonPanel ru={!en} ownerId={owner} scopeId={scopeId} sources={sources} initialRequest={initialRequest} onClose={onClose}/>}
    </Suspense>
  </section>;
}
