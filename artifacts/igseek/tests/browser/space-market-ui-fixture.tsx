import React from "react";
import {createRoot} from "react-dom/client";
import "@/index.css";
import "@/styles/linear-system.css";
import "@/styles/workspace.css";
import {SpaceView} from "@/components/space/SpaceView";
createRoot(document.getElementById("root")!).render(<SpaceView getToken={async()=>"fixture"} accountId="test-only" isGuest={false} onClearDraft={()=>{}}/>);
