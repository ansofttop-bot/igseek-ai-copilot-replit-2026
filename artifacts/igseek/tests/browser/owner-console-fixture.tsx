import React from "react";
import {createRoot} from "react-dom/client";
import {AccountSettingsScreen} from "@/components/account/AccountSettingsScreen";
import {SpaceView} from "@/components/space/SpaceView";
import type {LangCode} from "@/lib/i18n";
import "@/styles/new-chat.css";
import "@/styles/linear-system.css";
import "@/styles/workspace.css";
const q=new URLSearchParams(location.search);
const lang=(q.get("lang")||"en") as LangCode,theme=q.get("theme")||"light";
document.documentElement.classList.toggle("dark",theme==="dark");
document.documentElement.style.colorScheme=theme;
document.documentElement.dir=lang==="ar"?"rtl":"ltr";
localStorage.setItem("igseek:lang",lang);
createRoot(document.getElementById("root")!).render(q.get("mode")==="space"?<SpaceView lang={lang} getToken={async()=>null} isGuest={true} onClearDraft={()=>{}}/>:
 <AccountSettingsScreen user={{id:"fixture-user",name:"Fixture",email:"fixture@example.invalid",since:"2026-01-01"}} isGuest={false} canEditName={false}
 subscription={{plan:"free",isPro:false,isUltra:false,status:"free",startedAt:null,expiresAt:null,daysLeft:0,lastKeyId:null,durationDays:0}} isCloudAccount={true}
 sync={{uid:"fixture-user",status:"idle",lastSyncedAt:null,error:null,counts:{projects:0,chats:0,library:0,memories:0}}} syncing={false}
 imageUsage={0} imageLimit={5} lang={lang} t={x=>x} onClose={()=>{}} onSignOut={()=>{}} onSync={()=>{}} onOpenPlan={()=>{}} onOpenAppearance={()=>{}} onReset={()=>{}}/>);
