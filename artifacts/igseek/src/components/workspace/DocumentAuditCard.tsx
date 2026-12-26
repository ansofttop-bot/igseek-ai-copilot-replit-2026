import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, Download } from "lucide-react";
import { parseDocumentAudit, auditSections, auditTerms, buildAuditDocx, AUDIT_DOCX_MIME } from "@/lib/document-audit";
import { saveChatFile } from "@/lib/save-chat-file";

function AuditText({text}:{text:string}) {
  return <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]" dir="auto">{text}</p>;
}

export function DocumentAuditCard({content,ru}:{content:string;ru:boolean}) {
  const audit=useMemo(()=>parseDocumentAudit(content),[content]);
  const t=auditTerms(ru);
  const [prepared,setPrepared]=useState<{audit:typeof audit,ru:boolean,file:File}|null>(null);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  const [status,setStatus]=useState("");
  useEffect(()=>{
    let live=true;
    setPrepared(null);
    setFailed(false);
    setStatus("");
    if(audit) void buildAuditDocx(audit,ru).then(blob=>{
      if(live) setPrepared({audit,ru,file:new File([blob],ru?"Протокол разногласий.docx":"Draft schedule of disagreements.docx",{type:AUDIT_DOCX_MIME})});
    }).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false};
  },[audit,ru,retry]);
  if(!audit)return <p role="alert" className="rounded-xl border border-border p-3">{t.invalid}</p>;
  const {checked,unresolved,market}=auditSections(audit);
  const file=prepared?.audit===audit&&prepared.ru===ru?prepared.file:null;
  async function save(){
    if(!file)return;
    try{
      const result=await saveChatFile(file);
      setStatus(result==="unsupported"?(ru?"Откройте чат в браузере для сохранения Word.":"Open the chat in a browser to save Word files."):
        result==="cancelled"?"":(ru?"Сохранение начато.":"Save started."));
    }catch{setStatus(ru?"Не удалось сохранить файл. Повторите попытку.":"Could not save the file. Try again.");}
  }
  return <section data-testid="document-audit-card" aria-label={t.title} className="w-full min-w-0 max-w-full space-y-3 rounded-2xl border border-border bg-surface p-3 text-sm text-foreground [overflow-wrap:anywhere]">
    <header className="flex items-start gap-2">
      <ClipboardCheck aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-brand"/>
      <div className="min-w-0 flex-1">
        <h3 className="text-[1rem] font-semibold">{t.title}</h3>
        <p className="text-xs text-muted-foreground">{t.documentTypes[audit.documentType]} · {checked.length} {ru?"с цитатами":"with excerpts"} · {unresolved.length} {ru?"тем для проверки":"review topics"}</p>
      </div>
    </header>
    <p className="m-0 rounded-lg bg-muted/40 p-2.5 text-xs leading-relaxed text-foreground">{t.disclaimer}</p>
    <div className="space-y-2">
      <h4 className="font-semibold">{t.checked}</h4>
      {!checked.length&&<p className="text-xs leading-relaxed text-muted-foreground">{t.empty}</p>}
      {checked.map((f,index)=><details key={index} className="rounded-xl border border-border bg-background/45" open={index===0}>
        <summary className="cursor-pointer min-h-11 px-3 py-2.5 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <span>{index+1}. {t.categories[f.category]}</span>
          <span className="ml-1.5 text-xs font-normal text-muted-foreground"> · {ru?"Риск":"Risk"}: {t.levels[f.severity]}</span>
        </summary>
        <div className="space-y-3 border-t border-border/70 p-3">
          <div className="space-y-1">
            <h5 className="text-xs font-medium text-muted-foreground">{t.quote} · {t.source} {f.source}</h5>
            <blockquote className="m-0 border-s-2 border-border px-2.5 py-0.5">
              <AuditText text={f.quote!}/>
            </blockquote>
          </div>
          <div className="space-y-1">
            <h5 className="text-xs font-medium text-muted-foreground">{t.interpretation}</h5>
            <AuditText text={f.interpretation??t.noInterpretation}/>
          </div>
          <div className="space-y-1">
            <h5 className="text-xs font-medium text-muted-foreground">{t.revision}</h5>
            <AuditText text={f.revision??t.noRevision}/>
          </div>
        </div>
      </details>)}
    </div>
    {!!unresolved.length&&<div className="space-y-1.5">
      <h4 className="font-semibold">{t.checklist}</h4>
      <p className="text-xs text-muted-foreground">{t.unresolvedNote}</p>
      <ul className="m-0 list-disc space-y-1 ps-4">{unresolved.map(c=><li key={c}>{t.categories[c]}</li>)}</ul>
    </div>}
    <div className="space-y-2">
      <h4 className="font-semibold">{t.market}</h4>
      {!market.length?<p className="text-xs text-muted-foreground">{t.emptyMarket}</p>:<>
        <p className="text-xs text-muted-foreground">{t.marketNote}</p>
        <ul className="m-0 list-none space-y-2 p-0">{market.map((x,i)=><li className="space-y-1 rounded-lg border border-border p-2" key={i}>
          <div className="text-xs text-muted-foreground">{t.source} {x.source}</div><AuditText text={x.quote}/>
        </li>)}</ul>
      </>}
    </div>
    <footer className="space-y-1.5 border-t border-border pt-3">
      <p className="font-medium">{t.protocol}</p>
      <button type="button" disabled={!file} onClick={()=>void save()} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-start font-medium transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60">
        <Download size={16} aria-hidden="true" className="shrink-0"/>{t.export}
      </button>
      {failed?<button type="button" onClick={()=>setRetry(x=>x+1)} className="block min-h-11 text-start text-xs underline">{ru?"Ошибка подготовки Word. Повторить":"Word preparation failed. Retry"}</button>:!file&&<p className="text-xs text-muted-foreground">{ru?"Подготавливаю Word…":"Preparing Word…"}</p>}
      {!!status&&<p role="status" className="text-xs text-muted-foreground">{status}</p>}
    </footer>
  </section>;
}
