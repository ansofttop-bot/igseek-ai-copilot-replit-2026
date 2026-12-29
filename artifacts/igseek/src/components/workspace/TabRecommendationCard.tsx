import { useState } from "react";
import { ArrowUpRight, Bookmark, Code2, Library, MessageCircle, Workflow, Compass, Check, Copy } from "lucide-react";
import { useT } from "@/lib/i18n";
import { readTabRecommendation, type OriginTab } from "@/lib/tab-recommendation";

const meta = {
  chat:["Chat","Ask a question or discuss an idea without opening a project.",MessageCircle],
  assistant:["Kitsun","Use Kitsun for multi-step tasks, browser actions and workspace tools.",Compass],
  engine:["Engine","Full-stack development workspace, files, and live preview",Code2],
  flow:["Assistant: Plans","Describe a task to get a plan and a report.",Workflow],
  library:["Library","Storage for files, documents, and attachments",Library],
  saved:["Saved","Bookmarks and saved messages",Bookmark],
} as const;

// A separate explicit clipboard action lets the user carry their own visible question.
// Opening a tab never overwrites a destination draft or implicitly sends anything.
export function TabRecommendationCard({value,origin,requestText}:{value:unknown;origin:OriginTab;requestText?:string}) {
  const t=useT(), [hidden,hide]=useState(false), [copied,setCopied]=useState<"idle"|"yes"|"no">("idle");
  const card=readTabRecommendation(value,origin);
  if (!card || hidden) return null;
  const [name,reason,Icon]=meta[card.targetTab];
  return <section aria-label={t("Recommended section:")} className="w-full min-w-0 max-w-full rounded-2xl border border-border bg-surface p-3 text-start text-foreground" data-tab-recommendation={card.targetTab}>
    <div className="flex items-start gap-2"><Icon size={17} aria-hidden="true" className="mt-1 shrink-0"/><div className="min-w-0"><strong className="text-sm break-words">{t(name)}</strong><p className="mt-0.5 text-xs leading-relaxed text-muted-foreground break-words">{t(reason)}</p></div></div>
    <div className="mt-2 flex flex-wrap items-center gap-1">
      <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-foreground px-3 text-xs font-medium text-background" onClick={()=>window.dispatchEvent(new CustomEvent("igseek:navigate-tab",{detail:card.targetTab}))}>{t("Open")} {t(name)}<ArrowUpRight size={14} aria-hidden="true"/></button>
      {requestText?.trim() && requestText.length<=8000 && !/data:[^\s]{1,160};base64,|<!--IGFILE:/iu.test(requestText) && <button type="button" className="inline-flex min-h-11 items-center gap-1 px-2 text-xs" onClick={async()=>{try{await navigator.clipboard.writeText(requestText);setCopied("yes");}catch{setCopied("no");}}}>{copied==="yes"?<Check size={14}/>:<Copy size={14}/>} {t("Copy my request")}</button>}
      <button type="button" className="min-h-11 px-2 text-xs text-muted-foreground" onClick={()=>hide(true)}>{t("Dismiss")}</button>
    </div><span className={copied==="no"?"mt-1 block text-xs text-muted-foreground":"sr-only"} role="status">{copied==="yes"?t("Copied"):copied==="no"?t("Could not copy the text."):""}</span>
  </section>;
}
