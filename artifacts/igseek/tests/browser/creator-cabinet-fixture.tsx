import {CreatorPersonalizationContext,useVerifiedCreatorPersonalization} from "@/components/creator/CreatorCustomization";
import {useCreatorPins} from "@/components/creator/CreatorPins";
import React from "react";
import {createRoot} from "react-dom/client";
import {CreatorAccountEntry} from "@/components/creator/CreatorAccountEntry";
import {CreatorLoginPrompts} from "@/components/creator/CreatorConsent";
import {CreatorTelegram} from "@/components/creator/CreatorTelegram";
import "@/styles/new-chat.css";
import "@/styles/linear-system.css";
import "@/components/creator/creator.css";
const q=new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark",q.get("theme")==="dark");
document.documentElement.style.colorScheme=q.get("theme")==="dark"?"dark":"light";
localStorage.setItem("igseek:lang",q.get("lang")||"en");
const mode=q.get("mode");
function Pins(){
  const pins=useCreatorPins(()=>{});
  return <>{pins.buttons}{pins.dialog}</>;
}
function PinnedWorkspace(){
  const session=useVerifiedCreatorPersonalization("fixture-user");
  return <CreatorPersonalizationContext.Provider value={session}><Pins/></CreatorPersonalizationContext.Provider>;
}
createRoot(document.getElementById("root")!).render(mode==="pins"?<PinnedWorkspace/>:mode==="login"?<CreatorLoginPrompts ownerId="fixture-user"/>:
  mode==="telegram"?<section className="ig-creator-dialog" style={{padding:20,overflowY:"auto"}}><CreatorTelegram ownerId="fixture-user" draft={{draftId:"fixture-draft",kind:q.get("kind")==="idea"?"idea":"post"}} onBack={()=>{}}/></section>:
  <CreatorAccountEntry ownerId="fixture-user"/>);
