import React,{useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {ApkModelAgentSheet} from "@/components/apk/ApkModelAgentSheet";
import {Composer} from "@/components/workspace/WorkspaceShell";
import {origin14ToolActions} from "@/components/workspace/origin14-tool-actions";
import {verifiedOriginToolBadge,type OriginToolBadge} from "@/lib/origin14-tool-catalog";
import {origin14Status,origin14Reply} from "@/lib/origin14-client";
function Fixture(){
 const [access,setAccess]=useState<{uid:string;configured:boolean}|null>(null),[selected,setSelected]=useState(false),[open,setOpen]=useState(true),[text,setText]=useState("");
 useEffect(()=>{const c=new AbortController();origin14Status("fixture-user",c.signal).then(setAccess).catch(()=>setAccess(null));return()=>c.abort()},[]);
 const [badge,setBadge]=useState<OriginToolBadge|null>(null),[draft,setDraft]=useState(""),field=useRef<HTMLTextAreaElement>(null);
 return <><button onClick={()=>setOpen(true)}>Choose model</button><div role="log">{text}</div>{badge&&<div data-testid="tool-receipt">{badge.name}: {badge.ok?"done":"no results"}</div>}
 {selected && <Composer field={field} value={draft} change={setDraft} plugins={origin14ToolActions(false,setDraft,()=>field.current?.focus())}
  model="Origin 14B" choose={()=>setOpen(true)} mic={()=>{}} research={false} stop={()=>{}}
  send={()=>origin14Reply("fixture-user",[{role:"user",content:draft}],new AbortController().signal)
     .then(r=>{setBadge(verifiedOriginToolBadge(r.toolReceipt));setText(r.text??"")})}/>}
 <ApkModelAgentSheet open={open} isPro isUltra model="instinct" agent="universal" models={[{id:"instinct",tag:"",name:"IGseek Instinct"}]} agents={[]} onClose={()=>setOpen(false)} onSelectModel={()=>setSelected(false)} onSelectAgent={()=>{}} onOpenPro={()=>{}} origin14Authorized={!!access} origin14Available={!!access?.configured} origin14Selected={selected} onSelectOrigin14={()=>setSelected(true)}/></>
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
