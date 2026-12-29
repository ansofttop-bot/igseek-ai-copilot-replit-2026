import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {CreatorChats} from "../../../src/components/creator/CreatorChats";
function Fixture(){
 const [draft,setDraft]=useState("");
 const member=new URL(location.href).searchParams.has("member");
 return <><CreatorChats ownerId="fixture-creator" verified={true} capabilities={member?[]:["creator:ideas","creator:posts","creator:polls"]} onReviewTelegram={d=>setDraft(JSON.stringify(d))}/><output id="fixture-review">{draft}</output></>;
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><Fixture/></React.StrictMode>);
