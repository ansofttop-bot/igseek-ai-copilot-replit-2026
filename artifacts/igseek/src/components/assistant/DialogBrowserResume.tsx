import { useEffect, useRef, useState } from "react";
import { Globe } from "lucide-react";
import { AssistantBrowserPreview, type BrowserControlReply } from "./AssistantBrowserPreview";
import type { BrowserPreview } from "@/lib/browser-preview";

const key = (owner: string, dialog: string) => "igseek:browser-used:v1:"+JSON.stringify([owner, dialog]);

// This is a UI hint, not a browsing record or a bearer capability. Never store
// a URL, screenshot, cookie, credential, page text or manual-control token.
export function markDialogBrowser(owner: string | null | undefined, dialog: string | null | undefined, status: BrowserPreview["status"]) {
  if (!owner || !dialog || owner === "guest" || owner.startsWith("local_")) return;
  try {
    if (status === "ready") sessionStorage.setItem(key(owner,dialog),"1");
    if (status === "closed" || status === "expired") sessionStorage.removeItem(key(owner,dialog));
  } catch { /* Optional UX: status/screenshot still work from chat. */ }
}

type Control = (input: Record<string,unknown>, keepalive?:boolean) => Promise<BrowserControlReply>;
// Remount with a new key on owner/thread switch. Reacquire from the server on
// explicit user intent, not on every app launch, and never auto-open an address.
export function DialogBrowserResume({owner, dialog, en, control, onManualChange}:{
  owner:string; dialog:string; en:boolean; control:Control; onManualChange:(v:boolean)=>void
}) {
  const [known] = useState(()=>{ try { return sessionStorage.getItem(key(owner,dialog))==="1"; } catch {return false;} });
  const [frame,setFrame]=useState<BrowserPreview>(), [pending,setPending]=useState(false), [error,setError]=useState(false);
  const mounted=useRef(true), busy=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const resume=async()=>{
    if(busy.current)return;busy.current=true;setPending(true);setError(false);
    try {
      const current=await control({action:"status"});
      if(!mounted.current)return;
      if(!current.ok||!current.preview){setError(true);return;}
      if(current.preview.status!=="ready"){
        markDialogBrowser(owner,dialog,current.preview.status);setFrame(current.preview);return;
      }
      const result=await control({action:"screenshot"});
      if(!mounted.current)return;
      if(result.ok && result.preview)setFrame(result.preview);
      else if(result.code==="browser_manual_control")setFrame(current.preview); // use Take control to replace a stale human lease
      else if(result.code==="browser_no_session"||result.code==="browser_expired"){
        markDialogBrowser(owner,dialog,"expired");setFrame({status:"expired"});
      }else setError(true);
    }catch{if(mounted.current)setError(true);}
    finally{busy.current=false;if(mounted.current)setPending(false);}
  };
  if(!known)return null;
  if(frame)return <AssistantBrowserPreview frame={frame} en={en} control={control} onManualChange={onManualChange}/>;
  return <div className="my-2 text-sm"><button type="button" className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border px-3" disabled={pending} onClick={()=>void resume()}><Globe size={15}/>{en?"Return to this browser":"Вернуться к браузеру"}</button>
    {error&&<p role="status" className="mt-1 text-muted-foreground">{en?"Could not check the session. Try again.":"Не удалось проверить сеанс. Попробуй ещё раз."}</p>}</div>;
}
