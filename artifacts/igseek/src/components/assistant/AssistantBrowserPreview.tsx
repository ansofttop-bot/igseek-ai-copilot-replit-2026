import { useEffect, useRef, useState } from "react";
import { Globe, Maximize2, X, Hand, ChevronLeft, ChevronRight, RefreshCw, ArrowUp, ArrowDown, Keyboard } from "lucide-react";
import type { BrowserPreview } from "@/lib/browser-preview";

const actionLabels = {
  open: ["Page opened", "Страница открыта"], click: ["Element clicked", "Нажатие выполнено"],
  fill: ["Field filled", "Поле заполнено"], submit_form: ["Form submitted", "Форма отправлена"],
  extract: ["Page read", "Страница прочитана"], download: ["File downloaded", "Файл скачан"],
  back: ["Navigated back", "Переход назад"], forward: ["Navigated forward", "Переход вперёд"],
  reload: ["Page reloaded", "Страница перезагружена"], status: ["Page status", "Состояние страницы"],
  screenshot: ["Screenshot requested", "Запрошен снимок"], scroll: ["Page scrolled", "Страница прокручена"],
  close: ["Session closed", "Сеанс закрыт"],
} as const;
export type BrowserControlReply = { ok: boolean; code?: string; preview?: BrowserPreview; controlId?: string; frameId?: string; reviewed?:{digest:string;size:number} };
type Control = (input: Record<string, unknown>, keepalive?: boolean) => Promise<BrowserControlReply>;
type Manual = {controlId:string;frameId:string};
const cls = "inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-40";

export function AssistantBrowserPreview({ frame, en, control, onManualChange, workspaceFiles=false }: { workspaceFiles?:boolean; frame: BrowserPreview; en: boolean; control?: Control; onManualChange?: (active:boolean)=>void }) {
  const full = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLImageElement>(null);
  const previewAlert = useRef<HTMLParagraphElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [broken, setBroken] = useState<string | undefined>();
  const [manualFrame, setManualFrame] = useState<BrowserPreview>();
  const [manual, setManual] = useState<Manual>();
  const manualRef = useRef<Manual | undefined>(undefined);
  const controlRef = useRef(control);
  const changeRef = useRef(onManualChange);
  controlRef.current=control; changeRef.current=onManualChange;
  const leaseControl=useRef<Control | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const [error,setError] = useState("");
  const [typed,setTyped] = useState("");
  const [filePath,setFilePath] = useState(frame.suggestedUpload||"");
  const [selected,setSelected] = useState<{path:string;origin:string;frameId:string;digest:string;size:number}|undefined>();
  const [fileResult,setFileResult] = useState("");
  const [address,setAddress] = useState("");
  const drag = useRef<{x:number;y:number} | undefined>(undefined);
  const visible = manualFrame || frame;
  const shot = visible.screenshot && visible.screenshot !== broken ? visible.screenshot : undefined;
  const title = visible.title || visible.origin;
  const label = en ? "Assistant browser" : "Браузер ассистента";
  const statuses = en
    ? { ready: "Page update", unavailable: "Unavailable", error: "Action failed", closed: "Session ended", expired:"Session expired" }
    : { ready: "Страница обновлена", unavailable: "Недоступен", error: "Ошибка действия", closed: "Сеанс завершён", expired:"Время сеанса истекло" };
  const notices = en
    ? { unavailable: "The browser is not available in this environment.", error: "The browser could not complete this action.", closed: "There is no active browser. Ask to open a page to start again.",expired: "The private session expired. Ask to open a page to start a new session." }
    : { unavailable: "В этой среде браузер недоступен.", error: "Браузер не смог выполнить это действие.", closed: "Активного браузера нет. Попроси открыть страницу, чтобы начать снова.",expired:"Время сеанса истекло. Попроси открыть сайт, чтобы начать новый сеанс." };
  const step = visible.status === "ready" && visible.action ? actionLabels[visible.action][en ? 0 : 1] : statuses[visible.status];
  const alt = en ? "Screenshot of the browser page" : "Снимок страницы браузера";
  const failures = (code?:string) => {
    if(code==="browser_upload_source_unavailable") return en?"This file is unavailable in this conversation. Check its path, type and 2 MiB limit.":"Файл недоступен в этом диалоге. Проверь путь, тип и ограничение 2 МиБ.";
    if(code==="browser_upload_target_unavailable") return en?"The same HTTPS page must show one visible upload field.":"На той же HTTPS-странице должно быть одно видимое поле для файла.";
    if(code==="browser_upload_source_changed") return en?"The file changed. Review it again before sharing.":"Файл изменился. Проверь его ещё раз перед отправкой.";
    if(code==="browser_effect_unconfirmed") return en?"Check the page before trying again: the file may already be attached.":"Проверь страницу перед повтором: файл мог уже прикрепиться.";
    if(code==="browser_busy") return en?"The browser is busy. Try again shortly.":"Браузер занят. Повтори через несколько секунд.";
    if(code==="browser_no_session"||code==="browser_expired"||code==="browser_manual_expired") return en?"Browser session or control expired. Open a page or take control again.":"Сеанс или ручное управление истекли. Открой страницу или перехвати управление заново.";
    if(code==="browser_stale_frame") return en?"Page changed. Refresh the preview.":"Страница изменилась. Обнови снимок.";
    if(code==="browser_manual_input_blocked") return en?"Click a non-sensitive text field first.":"Сначала нажми на обычное текстовое поле; секретные поля заблокированы.";
    if(code==="browser_auth_required") return en?"Sign in again.":"Войди в аккаунт заново.";
    return en?"Browser action failed. Refresh the preview or try again.":"Действие не выполнено. Обнови снимок или попробуй ещё раз.";
  };
  const showPreview = () => {
    const dialog = full.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    setPreviewOpen(true);
  };
  useEffect(() => {
    // Expiry removes the manual action controls, including the focused button.
    // Move focus to the visible explanation instead of the disappearing control.
    if (previewOpen && error && !manual && previewAlert.current && full.current?.open) {
      full.current.scrollTop = 0;
      previewAlert.current.focus({ preventScroll: true });
    }
  }, [previewOpen, error, manual]);
  const setControl = (next: Manual | undefined) => {
    manualRef.current=next; setManual(next); changeRef.current?.(!!next);
  };
  const execute = async (action: string, values: Record<string,unknown> = {}): Promise<boolean> => {
    if (!controlRef.current || busy.current) return false;
    const before = manualRef.current;
    const requestControl = before ? (leaseControl.current || controlRef.current) : controlRef.current;
    if(action!=="close"&&action!=="manual_takeover"&&!before) return false;
    busy.current=true; setPending(true); setError(""); setSelected(undefined); setFileResult("");
    try {
      const result=await requestControl({action,...(before||{}),...values});
      if(!mounted.current) {
        if(result.controlId) void requestControl({action:"manual_release",controlId:result.controlId},true).catch(()=>{});
        return false;
      }
      if(!result.ok) {
        setError(failures(result.code));
        if(result.code==="browser_manual_expired"||result.code==="browser_expired"||result.code==="browser_no_session"||result.code==="browser_auth_required") setControl(undefined);
        return false;
      }
      if(result.preview) {setManualFrame(result.preview);setAddress(result.preview.origin||"");}
      if(action==="manual_release"||action==="close") {
        setControl(undefined);full.current?.close();return true;
      }
      if(!result.controlId||!result.frameId) {setError(failures());return false;}
      leaseControl.current=requestControl;
      setControl({controlId:result.controlId,frameId:result.frameId});
      if(action==="review_workspace_upload" && result.reviewed && typeof values.path==="string" && result.preview?.origin===values.destinationOrigin && result.preview?.origin){
        setSelected({path:values.path,origin:result.preview.origin,frameId:result.frameId,digest:result.reviewed.digest,size:result.reviewed.size});
      }
      if(action==="manual_takeover") { if (frame.suggestedUpload) setFilePath(result.preview?.origin===frame.origin ? frame.suggestedUpload : ""); showPreview(); }
      return true;
    } catch { if(mounted.current)setError(failures()); return false; }
    finally {busy.current=false;if(mounted.current)setPending(false);}
  };
  const executeRef=useRef(execute);executeRef.current=execute;
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      const session=manualRef.current;
      if(session) void leaseControl.current?.({action:"manual_release",controlId:session.controlId},true).catch(()=>{});
    };
  },[]);
  const point=(clientX:number,clientY:number,rect:DOMRect)=>({
    x:Math.max(0,Math.min(1,(clientX-rect.left)/rect.width)),
    y:Math.max(0,Math.min(1,(clientY-rect.top)/rect.height)),
  });
  const wheel = (deltaX:number,deltaY:number,x=0.5,y=0.5)=>executeRef.current("manual_scroll",{x,y,deltaX:Math.max(-1800,Math.min(1800,deltaX)),deltaY:Math.max(-1800,Math.min(1800,deltaY))});
  useEffect(()=>{
    if(!manual||!surface.current)return;
    const img=surface.current;
    const listener=(e:WheelEvent)=>{e.preventDefault();const p=point(e.clientX,e.clientY,img.getBoundingClientRect());const scale=e.deltaMode===1?25:e.deltaMode===2?500:1;void wheel(e.deltaX*scale,e.deltaY*scale,p.x,p.y);};
    img.addEventListener("wheel",listener,{passive:false});
    return ()=>img.removeEventListener("wheel",listener);
  },[!!manual,shot]);
  const button=(name:string,action:string,icon:React.ReactNode,args?:Record<string,unknown>)=><button type="button" className={cls} disabled={pending} onClick={()=>void execute(action,args)} aria-label={name} title={name}>{icon}<span className="sr-only">{name}</span></button>;
  return (
    <section aria-label={label} data-browser-preview={visible.status}
      className="ig-a-browser my-2 w-full min-w-0 max-w-xl overflow-hidden rounded-xl border border-border bg-surface text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
        <span className="flex items-center gap-2 text-sm font-medium"><Globe size={16} aria-hidden="true" />{label}</span>
        <span role="status" className="text-xs text-muted-foreground">{manual?(en?"You control the browser":"Управляете вы"):step}</span>
      </div>
      {visible.status !== "ready" ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">{notices[visible.status]}</p>
      ) : (
        <>
          <div className="min-w-0 px-3 py-2">
            {title && <div dir="auto" className="break-words text-sm font-medium">{title}</div>}
            {visible.origin && title !== visible.origin && <div dir="ltr" className="mt-0.5 truncate text-xs text-muted-foreground">{visible.origin}</div>}
            {!shot && <span className="text-xs text-muted-foreground">{en ? "No screenshot for this step." : "Для этого шага снимка нет."}</span>}
          </div>
          {shot && (
            <>
              <button type="button" className="relative block w-full cursor-zoom-in border-t border-border bg-muted/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                onClick={showPreview} aria-haspopup="dialog"
                aria-label={en ? "Enlarge page screenshot" : "Увеличить снимок страницы"}>
                <img src={shot} alt={alt} onError={() => setBroken(shot)} className="mx-auto max-h-72 w-full object-contain" />
                <span aria-hidden="true" className="absolute right-2 top-2 rounded-md bg-black/70 p-1.5 text-white"><Maximize2 size={15} /></span>
              </button>
              <p className="px-3 py-1.5 text-xs text-muted-foreground">{en ? "Snapshot after a browser action" : "Снимок после действия браузера"}</p>
            </>
          )}
          {workspaceFiles&&frame.suggestedUpload&&!manual&&<p className="px-3 py-1 text-xs">{en?"Suggested attachment":"Предложен файл"}: <bdi>{frame.suggestedUpload}</bdi>. {en?"Take control to review. Nothing has been sent.":"Возьми управление, чтобы проверить. Файл ещё не отправлен."}</p>}
          {(control||manual)&&<div className="ig-a-browser-actions flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
            <button type="button" className={cls+" bg-brand/10"} disabled={pending} onClick={()=>manual?showPreview():void execute("manual_takeover")}>
              <Hand size={15}/>{manual?(en?"Manual controls":"Ручное управление"):(en?"Take control":"Взять управление на себя")}
            </button>
            {control && <button type="button" className={cls} disabled={pending} onClick={()=>void execute("close")}>{en?"End browser session":"Завершить сеанс"}</button>}
            {manual&&<button type="button" className={cls} disabled={pending} onClick={()=>void execute("manual_release")}>{en?"Return control to AI":"Вернуть управление ИИ"}</button>}
          </div>}
          {error&&!previewOpen&&<p role="alert" className="px-3 pb-2 text-xs text-red-500">{error}</p>}
        </>
      )}
      <dialog ref={full} onClose={() => setPreviewOpen(Boolean(full.current?.open))} aria-label={manual?(en?"Manual browser controls":"Ручное управление браузером"):alt} className="ig-a-browser-full fixed inset-0 m-auto max-h-[92dvh] w-[96vw] max-w-5xl overflow-y-auto rounded-xl border border-border bg-surface p-0 text-foreground backdrop:bg-black/65">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2">
          <span className="truncate text-sm font-medium">{manual?(en?"You control the browser":"Вы управляете браузером"):title||alt}</span>
          {manual&&<button type="button" className={cls} disabled={pending} onClick={()=>void execute("manual_release")}>{en?"Return control to AI":"Вернуть управление ИИ"}</button>}
          <button type="button" onClick={()=>full.current?.close()} aria-label={en?"Close preview":"Закрыть превью"} className="rounded-md p-2 hover:bg-muted"><X size={18}/></button>
        </div>
        {error && <p ref={previewAlert} role="alert" tabIndex={manual ? undefined : -1} className="break-words border-b border-border px-3 py-2 text-sm text-red-500">{error}</p>}
        {manual ? <>
          <div className="flex flex-wrap items-center gap-1 border-b border-border p-2">
            {button(en?"Back":"Назад","manual_back",<ChevronLeft size={17}/>)}
            {button(en?"Forward":"Вперёд","manual_forward",<ChevronRight size={17}/>)}
            {button(en?"Reload":"Перезагрузить","manual_reload",<RefreshCw size={17}/>)}
            <form className="flex min-w-[170px] flex-1 items-center gap-1" onSubmit={e=>{e.preventDefault();if(address.trim())void execute("manual_open",{url:address.trim()});}}>
              <input aria-label={en?"Web address":"Адрес сайта"} value={address} onChange={e=>setAddress(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm" inputMode="url"/>
              <button className={cls} disabled={pending||!address.trim()}>{en?"Open":"Открыть"}</button>
            </form>
            {button(en?"Scroll up":"Прокрутить вверх","manual_scroll",<ArrowUp size={17}/>,{x:.5,y:.5,deltaX:0,deltaY:-500})}
            {button(en?"Scroll down":"Прокрутить вниз","manual_scroll",<ArrowDown size={17}/>,{x:.5,y:.5,deltaX:0,deltaY:500})}
            <button type="button" className={cls} disabled={pending} onClick={()=>void execute("manual_refresh")}>{en?"Refresh preview":"Обновить снимок"}</button>
          </div>
          {shot&&<img ref={surface} src={shot} alt={alt} draggable={false} onError={()=>setBroken(shot)}
            className="block h-auto w-full cursor-crosshair select-none bg-black/10"
            style={{touchAction:"none",opacity:pending ? 0.7 : 1}}
            onPointerDown={e=>{if(pending)return;drag.current={x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}
            onPointerCancel={()=>{drag.current=undefined;}}
            onPointerUp={e=>{const start=drag.current;drag.current=undefined;if(!start||pending)return;const rect=e.currentTarget.getBoundingClientRect();const dx=e.clientX-start.x,dy=e.clientY-start.y;const pos=point(start.x,start.y,rect);if(Math.hypot(dx,dy)>16){void wheel(-dx*960/rect.width,-dy*640/rect.height,pos.x,pos.y);}else void execute("manual_click",point(e.clientX,e.clientY,rect));}}/>}
          <div className="space-y-2 border-t border-border p-2">
            {workspaceFiles&&visible.origin?.startsWith("https://")&&<details open={frame.suggestedUpload?true:undefined} className="rounded-lg border border-border px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">{en?"Attach a workspace file":"Прикрепить файл из диалога"}</summary>
              <form className="mt-2 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();if(manual && filePath.trim() && visible.origin)void execute("review_workspace_upload",{path:filePath.trim(),destinationOrigin:visible.origin});}}>
                <input value={filePath} onChange={e=>{setFilePath(e.target.value);setSelected(undefined);setFileResult("");}} maxLength={240} placeholder="/workspace/downloads/report.csv" aria-label={en?"Workspace file path":"Путь к файлу в диалоге"} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-2" />
                <button className={cls} disabled={pending||!filePath.trim()}>{en?"Review":"Проверить"}</button>
              </form>
              <p className="my-1 text-xs text-muted-foreground">{en?"Up to 2 MiB: TXT, MD, CSV, TSV, PDF, PNG, JPG or WebP.":"До 2 МиБ: TXT, MD, CSV, TSV, PDF, PNG, JPG или WebP."}</p>
              {selected&&selected.origin===visible.origin&&selected.frameId===manual.frameId&&<div className="mt-2 space-y-2">
                <p className="break-all">{en?"Attach":"Прикрепить"} <bdi>{selected.path}</bdi> ({selected.size.toLocaleString()} {en?"bytes":"байт"}) {en?"to":"на"} <bdi>{selected.origin}</bdi>? {en?"The site can read it immediately, even before you submit the form.":"Сайт сможет сразу прочитать файл, ещё до отправки формы."}</p>
                <button type="button" className={cls} disabled={pending} onClick={async()=>{if(await execute("manual_upload",{path:selected.path,destinationOrigin:selected.origin,digest:selected.digest,confirmShare:true})){setFilePath("");setFileResult(en?"Attached to the page. Form not submitted by IGseek.":"Файл прикреплён. IGseek не отправлял форму.");}}}>{en?"Allow attachment":"Разрешить прикрепление"}</button>
                <button type="button" className={cls} disabled={pending} onClick={()=>setSelected(undefined)}>{en?"Cancel":"Отмена"}</button>
              </div>}
              {fileResult&&<p role="status">{fileResult}</p>}
            </details>}
            <form onSubmit={async e=>{e.preventDefault();if(typed&&await execute("manual_type",{value:typed}))setTyped("");}} className="flex gap-1">
              <input value={typed} onChange={e=>setTyped(e.target.value)} maxLength={2000} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm" placeholder={en?"Type into selected field":"Текст для выбранного поля"} aria-label={en?"Type into webpage":"Ввести текст на странице"}/>
              <button className={cls} disabled={pending||!typed}><Keyboard size={16}/>{en?"Type":"Ввести"}</button>
            </form>
            <div className="flex flex-wrap gap-1">{["Tab","Shift+Tab","Enter","Backspace","Escape","ArrowLeft","ArrowRight"].map(key=><button type="button" key={key} className={cls} disabled={pending} onClick={()=>void execute("manual_key",{key})}>{key}</button>)}</div>
            <p className="text-xs text-muted-foreground">{pending?(en?"Updating browser…":"Браузер обновляется…"):(en?"Click/tap the page, swipe or scroll, then select a field to type. Do not enter passwords or codes.":"Нажимай на страницу, прокручивай колесом или свайпом. Для ввода выбери поле. Не вводи пароли и коды.")}</p>
          </div>
        </>:<>{shot&&<img src={shot} alt={alt} className="block max-h-[76dvh] max-w-full object-contain"/>}</>}
      </dialog>
    </section>
  );
}
