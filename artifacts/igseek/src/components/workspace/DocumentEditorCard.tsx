import { useMemo, useRef, useState } from "react";
import { BookOpenCheck, Download, FileText } from "lucide-react";
import {
  DOCUMENT_MIME, DOCUMENT_STARTER_FORMAT, blankDocumentMetadata,
  buildDocumentEditorDocx, parseDocumentEditor, validateDocumentExport,
  type DocumentEditor, type DocumentExport, type DocumentFormat, type DocumentMetadata,
} from "@/lib/document-editor";
import { attachmentName, saveChatFile } from "@/lib/save-chat-file";
import "./document-editor.css";

function Editor({proposal,ru}:{proposal:DocumentEditor;ru:boolean}) {
  const l=(en:string,rus:string)=>ru?rus:en;
  const [metadata,setMetadata]=useState<DocumentMetadata>(()=>blankDocumentMetadata(proposal.title));
  const [profile,setProfile]=useState<""|"starter"|"custom">("");
  const [format,setFormat]=useState<DocumentFormat>({...DOCUMENT_STARTER_FORMAT});
  const [draft,setDraft]=useState(()=>proposal.sections.map(s=>({heading:s.heading,text:s.paragraphs.join("\n\n")})));
  const [bibliography,setBibliography]=useState(()=>proposal.references.map(r=>r.citation).join("\n"));
  const [edited,setEdited]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [prepared,setPrepared]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const version=useRef(0);
  const invalidate=()=>{version.current++;setPrepared(null);setConfirmed(false);setNotice("");setError("");};
  const sourceBound=l("Quotes and listed references are copied from supplied text; their facts and bibliography have not been independently verified.","Цитаты и записи о литературе взяты из исходного текста. Их факты и библиография не проверены независимо.");
  const output:DocumentExport={
    metadata,format:{...format,profile:profile||"starter"},
    sections:draft.map(s=>({heading:s.heading,paragraphs:s.text.split(/\n[^\S\n]*\n/).map(x=>x.trim()).filter(Boolean)})),
    references:bibliography.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),ru,
  };
  const labels={structure:l("Structure","Структура"),logic:l("Logic","Логика"),clarity:l("Clarity / repetition","Ясность / повторы"),style:l("Wording","Формулировки"),citation:l("Source / citation","Источник / цитата")};
  const fields:{key:keyof DocumentMetadata;label:string}[]=[
    {key:"title",label:l("Document title","Название работы")},
    {key:"institution",label:l("Institution","Учебное заведение")},
    {key:"department",label:l("Department / faculty","Кафедра / факультет")},
    {key:"workType",label:l("Type of work","Вид работы")},
    {key:"author",label:l("Author","Автор")},
    {key:"reviewer",label:l("Reviewer / supervisor","Руководитель")},
    {key:"city",label:l("City","Город")},
    {key:"year",label:l("Year","Год")},
  ];
  const numeric:{key:"size"|"lineSpacing"|"indentMm"|"topMm"|"rightMm"|"bottomMm"|"leftMm";min:number;max:number;step:number;label:string}[]=[
    {key:"size",min:10,max:20,step:1,label:l("Font size (pt)","Размер шрифта, пт")},
    {key:"lineSpacing",min:1,max:2,step:.25,label:l("Line spacing","Межстрочный интервал")},
    {key:"indentMm",min:0,max:20,step:.5,label:l("First-line indent (mm)","Отступ первой строки, мм")},
    {key:"topMm",min:10,max:45,step:.5,label:l("Top margin (mm)","Верхнее поле, мм")},
    {key:"rightMm",min:10,max:45,step:.5,label:l("Right margin (mm)","Правое поле, мм")},
    {key:"bottomMm",min:10,max:45,step:.5,label:l("Bottom margin (mm)","Нижнее поле, мм")},
    {key:"leftMm",min:10,max:45,step:.5,label:l("Left margin (mm)","Левое поле, мм")},
  ];
  const prepare=async()=>{
    setError("");setNotice("");
    if(!profile||!confirmed||!validateDocumentExport(output)){setError(l("Check the selected requirements, text, and formatting values before exporting.","Проверьте выбранные требования, текст и значения оформления перед экспортом."));return;}
    const current=++version.current;setBusy(true);
    try{
      const bytes=await buildDocumentEditorDocx(output);
      if(version.current===current){
        setPrepared(new File([bytes],attachmentName(metadata.title,"docx"),{type:DOCUMENT_MIME}));
        setNotice(l("The DOCX is ready. Click Download to save it.","DOCX готов. Нажмите «Скачать», чтобы сохранить файл."));
      }
    } catch {if(version.current===current)setError(l("Couldn't create the DOCX. Your draft hasn't changed.","Не удалось создать DOCX. Ваш черновик не изменён."));}
    finally{setBusy(false);}
  };
  const download=async()=>{
    if(!prepared||busy)return;
    try{
      const result=await saveChatFile(prepared);
      if(result==="started")setNotice(l("Download started.","Скачивание началось."));
      if(result==="unsupported")setError(l("This app cannot save DOCX. Open the chat in your browser and retry.","Эта версия приложения не сохраняет DOCX. Откройте чат в браузере и повторите."));
    } catch {setError(l("Couldn't save the file. Try downloading it again.","Не удалось сохранить файл. Повторите скачивание."));}
  };

  return <section className="ig-document" aria-label={l("Document editor","Редактор документа")} data-testid="document-editor-card">
    <header className="ig-doc-head">
      <BookOpenCheck aria-hidden="true" size={20}/>
      <div><h3>{l("Document editor","Редактор работы")}</h3><span>{proposal.title}</span></div>
    </header>
    <p className="ig-doc-muted">{sourceBound}</p>
    <details className="ig-doc-details" open>
      <summary>{l("Editorial review","Анализ черновика")} <span>{proposal.findings.length}</span></summary>
      {!proposal.findings.length&&<p>{l("No specific findings were proposed. Review the revised draft yourself.","Конкретных замечаний не предложено. Проверьте исправленный текст самостоятельно.")}</p>}
      {proposal.findings.map((item,i)=><div className="ig-doc-finding" key={i}>
        <strong>{labels[item.kind]}</strong>
        <blockquote>{item.quote}</blockquote>
        <p>{item.comment}</p>
        {item.rephrase&&<p><b>{l("Possible rephrase","Вариант формулировки")}: </b>{item.rephrase}</p>}
      </div>)}
      {!!proposal.missing.length&&<div className="ig-doc-missing"><strong>{l("Check / supply before submitting","Что проверить или дополнить")}</strong><ul>{proposal.missing.map((x,i)=><li key={i}>{x}</li>)}</ul></div>}
    </details>
    <details className="ig-doc-details">
      <summary>{l("Original source text","Исходный текст")}</summary><pre className="ig-doc-source">{proposal.source}</pre>
    </details>
    <details className="ig-doc-details" open>
      <summary>{l("Revised draft","Исправленный вариант")}</summary>
      <p className="ig-doc-muted">{l("Check the revised wording and edit it before exporting. Facts may still need verification.","Проверьте и при необходимости отредактируйте формулировки. Факты могут требовать проверки.")}</p>
      <button type="button" className="ig-doc-ghost" onClick={()=>setEdited(x=>!x)}>{edited?l("View draft","Просмотр текста"):l("Edit text","Редактировать текст")}</button>
      {draft.map((s,i)=><div className="ig-doc-chapter" key={i}>
        {edited?<><label>{l("Section heading","Заголовок раздела")} {i+1}<input value={s.heading} maxLength={180} onChange={e=>{invalidate();setDraft(old=>old.map((v,j)=>j===i?{...v,heading:e.target.value}:v));}}/></label>
          <label>{l("Section text; blank line separates paragraphs","Текст раздела; пустая строка разделяет абзацы")} {i+1}
            <textarea rows={5} value={s.text} maxLength={30_000} onChange={e=>{invalidate();setDraft(old=>old.map((v,j)=>j===i?{...v,text:e.target.value}:v));}}/>
          </label></>:<>
          {s.heading&&<h4>{s.heading}</h4>}{s.text.split(/\n[^\S\n]*\n/).map((text,j)=><p key={j}>{text}</p>)}
        </>}
      </div>)}
    </details>
    <details className="ig-doc-details">
      <summary>{l("Bibliography","Список литературы")}</summary>
      {proposal.references.map((r,i)=><div className="ig-doc-finding" key={i}><p>{r.citation}</p><blockquote>{r.quote}</blockquote></div>)}
      {!proposal.references.length&&<p className="ig-doc-muted">{l("No bibliographic entries were supplied. Add only references you know are genuine.","Не найдено библиографических записей. Добавляйте только известные вам реальные источники.")}</p>}
      <label>{l("Entries for export (one per line)","Записи для экспорта (по одной на строку)")}<textarea rows={4} maxLength={30_000} value={bibliography} onChange={e=>{invalidate();setBibliography(e.target.value);}}/></label>
    </details>
    <details className="ig-doc-details" open>
      <summary>{l("DOCX formatting and title page","Оформление DOCX и титульный лист")}</summary>
      <label>{l("Formatting requirements","Требования к оформлению")}
        <select aria-label={l("Formatting requirements","Требования к оформлению")} value={profile} onChange={e=>{invalidate();const val=e.target.value as typeof profile;setProfile(val);setFormat({...DOCUMENT_STARTER_FORMAT,profile:val||"starter"});}}>
          <option value="">{l("Choose requirements","Выберите требования")}</option>
          <option value="starter">{l("Starting academic template (not certified)","Базовый учебный шаблон (без подтверждения ГОСТ)")}</option>
          <option value="custom">{l("My institution / applicable standard","Моя методичка / применимый стандарт")}</option>
        </select>
      </label>
      <p className="ig-doc-muted">{l("Standards and institutional rules differ. Naming a standard does not apply or certify its complete requirements. A4 template includes a cover, body, numbered footer (not on cover) and bibliography.","Стандарты и требования учебных заведений различаются. Название стандарта само по себе не применяет и не подтверждает все его требования. Шаблон A4 включает титульный лист, текст, номера страниц (кроме титульного листа) и список литературы.")}</p>
      {profile==="custom"&&<label>{l("Name / edition of requirements or handbook","Название и редакция стандарта / методички")}<input value={format.requirement} maxLength={400} onChange={e=>{invalidate();setFormat(f=>({...f,requirement:e.target.value}));}}/></label>}
      {!!profile&&<div className="ig-doc-grid">
        <label>{l("Font","Шрифт")}<select aria-label={l("Font","Шрифт")} disabled={profile!=="custom"} value={format.font} onChange={e=>{invalidate();setFormat(f=>({...f,font:e.target.value as DocumentFormat["font"]}));}}><option>Times New Roman</option><option>Arial</option><option>Calibri</option></select></label>
        {numeric.map(n=><label key={n.key}>{n.label}<input type="number" disabled={profile!=="custom"} min={n.min} max={n.max} step={n.step} value={Number.isFinite(format[n.key])?format[n.key]:""} onChange={e=>{invalidate();setFormat(f=>({...f,[n.key]:e.target.valueAsNumber}));}}/></label>)}
      </div>}
      <div className="ig-doc-grid" aria-label={l("Cover page details","Данные титульного листа")}>
        {fields.map(f=><label key={f.key}>{f.label}<input value={metadata[f.key]} maxLength={f.key==="title"?180:220} onChange={e=>{invalidate();setMetadata(m=>({...m,[f.key]:e.target.value}));}}/></label>)}
      </div>
      <p className="ig-doc-muted">{l("If details or references are missing, the file visibly leaves blanks rather than inventing them.","Если данные или источники не указаны, в файле будут явные пропуски, а не выдуманные сведения.")}</p>
      <label className="ig-doc-check"><input type="checkbox" checked={confirmed} disabled={!profile} onChange={e=>{version.current++;setPrepared(null);setError("");setNotice("");setConfirmed(e.target.checked);}}/>{l("I reviewed these settings and the draft against my requirements; the file is a draft, not certified compliance.","Я сверил настройки и текст со своими требованиями. Файл остаётся черновиком, без гарантии полного соответствия стандарту.")}</label>
    </details>
    {error&&<p className="ig-doc-error" role="alert">{error}</p>}
    {notice&&<p role="status" className="ig-doc-muted">{notice}</p>}
    <div className="ig-doc-actions">
      <button type="button" disabled={busy||!profile||!confirmed} onClick={prepare}><FileText aria-hidden="true" size={16}/>{busy?l("Preparing…","Подготовка…"):l("Prepare DOCX","Подготовить DOCX")}</button>
      {prepared&&<button type="button" onClick={download}><Download aria-hidden="true" size={16}/>{l("Download DOCX","Скачать DOCX")}</button>}
    </div>
  </section>;
}
export function DocumentEditorCard({content,ru}:{content:string;ru:boolean}){
  const parsed=useMemo(()=>parseDocumentEditor(content),[content]);
  if(!parsed)return <p role="alert" className="ig-document ig-doc-error">{ru?"Редактор не получил полный проверяемый черновик. Уточните исходный текст и повторите запрос.":"No complete, source-anchored draft arrived. Clarify the source and retry."}</p>;
  return <Editor key={content} proposal={parsed} ru={ru}/>;
}
