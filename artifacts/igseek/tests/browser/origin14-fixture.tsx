import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {ApkModelAgentSheet} from "@/components/apk/ApkModelAgentSheet";
import {origin14Status,origin14Reply} from "@/lib/origin14-client";
function Fixture(){
 const [access,setAccess]=useState<{uid:string;configured:boolean}|null>(null),[selected,setSelected]=useState(false),[open,setOpen]=useState(true),[text,setText]=useState("");
 useEffect(()=>{const c=new AbortController();origin14Status("fixture-user",c.signal).then(setAccess).catch(()=>setAccess(null));return()=>c.abort()},[]);
 return <><button onClick={()=>setOpen(true)}>Choose model</button><div role="log">{text}</div>
 <input aria-label="Message" id="prompt"/><button disabled={!selected} onClick={()=>origin14Reply("fixture-user",[{role:"user",content:(document.getElementById("prompt") as HTMLInputElement).value}],new AbortController().signal).then(r=>setText(r.text??""))}>Send</button>
 <ApkModelAgentSheet open={open} isPro isUltra model="instinct" agent="universal" models={[{id:"instinct",tag:"",name:"IGseek Instinct"}]} agents={[]} onClose={()=>setOpen(false)} onSelectModel={()=>setSelected(false)} onSelectAgent={()=>{}} onOpenPro={()=>{}} origin14Authorized={!!access} origin14Available={!!access?.configured} origin14Selected={selected} onSelectOrigin14={()=>setSelected(true)}/></>
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
