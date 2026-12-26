import {useId,useMemo,useRef,useState} from "react";
import {Calculator,Check,Clipboard,Download,Code2,RotateCcw,FileText} from "lucide-react";
import {buildMicroToolEmbed,buildMicroToolHtml,calculateMicroTool,initialMicroValues,MICRO_LIMITS,microSubmission,microSubmissionsJson,microMailDraft,validMicroRecipient,parseMicroTool,type MicroFailure,type MicroRawValues,type MicroSubmission,type MicroTool} from "@/lib/micro-tool";
import {saveChatFile} from "@/lib/save-chat-file";
import "@/styles/micro-tool.css";

type Values=Record<string,string|boolean>;
const emptyValues:Values={};
export function MicroToolCard({content,ru}:{content:string;ru:boolean}){
  const tool=useMemo(()=>parseMicroTool(content),[content]);
  if(!tool)return <p className="ig-micro-error" role="status">{ru?"Не удалось открыть этот микроинструмент: описание некорректно.":"Unable to open this micro-tool: invalid specification."}</p>;
  return <Tool key={content} tool={tool} ru={ru}/>;
}
function Tool({tool,ru}:{tool:MicroTool;ru:boolean}){
  const T=(r:string,e:string)=>ru?r:e;
  const id=useId(),calc=tool.kind==="calculator"?tool:null,form=tool.kind==="form"?tool:tool.followUp;
  const [values,setValues]=useState<Values>(()=>calc?initialMicroValues(calc):emptyValues);
  const [formValues,setFormValues]=useState<Values>(()=>form?initialMicroValues(form):emptyValues);
  const [changes,setChanges]=useState(0);
  const [entries,setEntries]=useState<MicroSubmission[]>([]);
  const [notice,setNotice]=useState("");
  const [showEmbed,setShowEmbed]=useState(false);
  const [copied,setCopied]=useState(false);
  const [recipient,setRecipient]=useState("");
  const [includeRecipient,setIncludeRecipient]=useState(false);
  const embedRef=useRef<HTMLTextAreaElement>(null);
  const fieldRefs=useRef(new Map<string,HTMLInputElement>());
  const results=useMemo(()=>calc?calculateMicroTool(calc,values):[],[calc,values]);
  const configured=validMicroRecipient(recipient)?recipient:undefined;
  const exportedRecipient=includeRecipient?configured:undefined;
  const mailto=configured&&entries.length?microMailDraft(configured,entries[entries.length-1]!):null;
  const embed=useMemo(()=>buildMicroToolEmbed(tool,ru,exportedRecipient)??"",[tool,ru,exportedRecipient]);
  const reasons:Record<MicroFailure,string>={missing:T("Заполните поля","Enter values"),invalid:T("Проверьте значения","Check values"),division:T("Деление на ноль","Division by zero"),domain:T("Недопустимый расчёт","Invalid calculation"),limit:T("Превышен предел","Value out of range")};
  const Icon=calc?Calculator:FileText;
  const change=(field:string,value:string|boolean,isForm=false)=>{
    (isForm?setFormValues:setValues)(prev=>({...prev,[field]:value}));
    setChanges(n=>n+1);setNotice("");
  };
  const submit=()=>{
    if(!form)return;
    if(entries.length>=MICRO_LIMITS.rows){setNotice(T("Лимит 100 записей. Скачайте данные и очистите список.","100 entry limit. Download and clear entries."));return;}
    const valid=microSubmission(tool,values,formValues);
    if(!valid.ok){
      const f=form.fields.find(x=>x.id===valid.field);
      fieldRefs.current.get(valid.field??"")?.focus({preventScroll:true});
      setNotice(f?T("Проверьте поле: ","Check field: ")+f.label:T("Сначала завершите корректный расчёт.","Complete a valid calculation first."));return;
    }
    setEntries(rows=>rows.length<MICRO_LIMITS.rows?[...rows,valid.submission]:rows);
    setFormValues(initialMicroValues(form));
    setNotice(T("Запись добавлена локально. Не отправлена.","Entry added locally. Not sent."));
  };
  const download=async(filename:string,body:string,mime:string)=>{
    try{
      const result=await saveChatFile(new File([body],filename,{type:mime}));
      if(result==="unsupported")setNotice(T("Скачивание недоступно в этой версии приложения. Откройте чат в браузере.","Downloads are unavailable here. Open this chat in a browser."));
    }catch{setNotice(T("Не удалось скачать файл.","Could not download file."));}
  };
  const copyEmbed=async()=>{
    setShowEmbed(true);
    try{
      await navigator.clipboard.writeText(embed);setCopied(true);setNotice(T("Код виджета скопирован.","Widget code copied."));
    }catch{
      requestAnimationFrame(()=>{embedRef.current?.focus();embedRef.current?.select();});
      setNotice(T("Выделенный код можно скопировать вручную.","Copy the selected code manually."));
    }
  };
  return <section className="ig-micro" aria-labelledby={id+"title"} data-testid="ig-micro-tool">
    <header className="ig-micro-header">
      <span className="ig-micro-glyph"><Icon aria-hidden="true" size={20}/></span>
      <div><small>{T("Микроинструмент","Micro-tool")} · {T("На устройстве","On-device")}</small><h3 id={id+"title"}>{tool.title}</h3></div>
    </header>
    {tool.description&&<p className="ig-micro-description">{tool.description}</p>}
    {calc&&<>
      <div className="ig-micro-fields">
        {calc.fields.map(f=><label key={f.id}>
          <span>{f.label}{f.unit&&<small> · {f.unit}</small>}</span>
          <input type="text" inputMode="decimal" maxLength={64} autoComplete="off" value={String(values[f.id]??"")} onChange={e=>change(f.id,e.target.value)} />
        </label>)}
      </div>
      <div className="ig-micro-results" aria-live="polite">
        {calc.outputs.map((o,i)=>{
          const r=results[i];
          return <div key={o.label} className="ig-micro-result"><span>{o.label}</span>
            <strong data-testid={"micro-result-"+i}>{r?.ok?new Intl.NumberFormat(ru?"ru":"en",{maximumFractionDigits:o.digits}).format(r.value):"—"}{r?.ok&&o.unit&&<small> {o.unit}</small>}</strong>
            {!r?.ok&&<small>{reasons[(r&&!r.ok?r.reason:"invalid")]}</small>}
          </div>;
        })}
      </div>
      <button type="button" className="ig-micro-reset" onClick={()=>{setValues(initialMicroValues(calc));setChanges(n=>n+1);setNotice("");}}><RotateCcw size={14} aria-hidden="true"/>{T("Сбросить значения","Reset values")}</button>
    </>}
    {form&&<div className="ig-micro-form">
      {calc&&<h4>{form.title}</h4>}
      {calc&&form.description&&<p className="ig-micro-description">{form.description}</p>}
      <p className="ig-micro-local-note">{T("Данные хранятся только в этой открытой карточке. Ничего не отправляется. Для настоящих заявок нужен подключённый и проверенный сервер.","Entries remain only in this open card. Nothing is sent. Live lead delivery requires a connected, verified backend.")}</p>
      <div className="ig-micro-fields">
        {form.fields.map(f=><label key={f.id} className={f.kind==="checkbox"?"ig-micro-checkbox":undefined}>
          <span>{f.label}{f.required&&" *"}</span>
          <input ref={n=>{if(n)fieldRefs.current.set(f.id,n);else fieldRefs.current.delete(f.id);}}
            type={f.kind==="checkbox"?"checkbox":f.kind==="email"?"email":"text"}
            inputMode={f.kind==="number"?"decimal":undefined} maxLength={MICRO_LIMITS.cell}
            aria-required={f.required} autoComplete="off" {...(f.kind==="checkbox"?{checked:formValues[f.id]===true}:{value:String(formValues[f.id]??"")})}
            onChange={e=>change(f.id,f.kind==="checkbox"?e.target.checked:e.target.value,true)}
          />
        </label>)}
      </div>
      <div className="ig-micro-actions">
        <button type="button" className="ig-micro-primary" onClick={submit}>{form.submitLabel}{T(" локально"," locally")}</button>
        <button type="button" disabled={!entries.length} onClick={()=>void download("igseek-entries.json",microSubmissionsJson(tool,entries),"application/json")}><Download aria-hidden="true" size={16}/>{T("Записи","Entries")} ({entries.length})</button>
        <button type="button" disabled={!entries.length} onClick={()=>{setEntries([]);setNotice(T("Записи удалены из этой карточки.","Entries cleared from this card."));}}>{T("Очистить","Clear")}</button>
      </div>
      <details className="ig-micro-mail">
        <summary>{T("Черновик письма (необязательно)","Email draft (optional)")}</summary>
        <p className="ig-micro-local-note">{T("Введите и проверьте адрес сами. IGseek не отправляет письма и не подтверждает, кому принадлежит адрес. Можно открыть черновик с последней локальной записью и отправить его вручную.","Enter and check the address yourself. IGseek does not send emails or verify ownership. You can open a draft containing the latest local entry and send it manually.")}</p>
        <label><span>{T("Email получателя","Recipient email")}</span><input type="email" autoComplete="off" maxLength={254} value={recipient} onChange={event=>{setRecipient(event.target.value);setIncludeRecipient(false);setCopied(false);}}/></label>
        {recipient&&!configured&&<p className="ig-micro-notice">{T("Проверьте адрес получателя.","Check the recipient address.")}</p>}
        {mailto&&<a className="ig-micro-mail-link" href={mailto}>{T("Открыть письмо → ","Open email draft → ")}{configured}</a>}
        {configured&&entries.length>0&&!mailto&&<p className="ig-micro-notice">{T("Запись слишком длинная для черновика. Скачайте её как файл.","Entry is too long for a draft. Download it as a file.")}</p>}
        {configured&&<label className="ig-micro-checkbox"><span>{T("Включить адрес в виджет (будет виден посетителям сайта)","Include recipient in widget (visible to website visitors)")}</span><input type="checkbox" checked={includeRecipient} onChange={event=>{setIncludeRecipient(event.target.checked);setCopied(false);}}/></label>}
      </details>
    </div>}
    <footer className="ig-micro-footer">
      <div className="ig-micro-actions">
        <button type="button" onClick={()=>void copyEmbed()}>{copied?<Check aria-hidden="true" size={16}/>:<Code2 aria-hidden="true" size={16}/>} {T("Код для сайта","Embed code")}</button>
        <button type="button" onClick={()=>{const html=buildMicroToolHtml(tool,ru,exportedRecipient);if(html)void download("igseek-micro-tool.html",html,"text/html");}}><Download aria-hidden="true" size={16}/>{T("HTML","HTML")}</button>
      </div>
      {showEmbed&&<div className="ig-micro-embed">
        <p>{T("Вставьте одну строку HTML на свой сайт. Виджет автономный, без хостинга IGseek. Выгрузка содержит шаблон без записей; адрес для писем включается только по вашему выбору.","Paste the single HTML line into your site. The widget is self-contained, not hosted by IGseek. Export includes the template, not entries; the email address is included only by choice.")}</p>
        <label><span>{T("Строка для встраивания","Embed line")}</span><textarea rows={2} ref={embedRef} readOnly wrap="off" value={embed} onFocus={e=>e.target.select()}/></label>
        <button type="button" onClick={()=>{embedRef.current?.focus();embedRef.current?.select()}}><Clipboard size={14} aria-hidden="true"/>{T("Выделить код","Select code")}</button>
      </div>}
      <small className="ig-micro-stats">{T("Локальная статистика (до закрытия)","Local session analytics")} · {T("Правки","Edits")}: {changes}{form&&` · ${T("Записи","Entries")}: ${entries.length}`}. {T("Без внешней аналитики.","No external analytics.")}</small>
      {notice&&<p className="ig-micro-notice" role="status">{notice}</p>}
    </footer>
  </section>;
}
