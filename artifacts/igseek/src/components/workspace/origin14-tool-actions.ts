import {Bot,Brain,FolderClosed,Zap,NotebookText,Calendar} from "lucide-react";
import {workspaceOffersTool} from "../../lib/chat-workspace-tools";
import {canUseTierTool} from "../../lib/tool-tier-policy";
import type {WorkspaceAction} from "./ActionMenu";
import {ORIGIN14_CHAT_TOOLS} from "../../lib/origin14-tool-catalog";
// All callbacks are local prefills; only submitting the visible composer performs the private read.
export function origin14ToolActions(ru:boolean,edit:(f:(draft:string)=>string)=>void,focus:()=>void):WorkspaceAction[]{
  return ORIGIN14_CHAT_TOOLS.map((t,i)=>({
    icon:[Bot,Brain,FolderClosed,Zap,NotebookText,Calendar][i],label:ru?t.ru:t.en,feature:t.name,
    run(){edit(draft=>draft.trim()?t.command+" "+draft:t.sample);focus();}
  })).filter(a=>workspaceOffersTool("chat",a.feature)&&canUseTierTool("free",a.feature));
}
