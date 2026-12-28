import {useEffect, useRef, useState} from "react";
import {buildTwin, parseTwinCsv, TWIN_MAX_BYTES, TwinError, type TwinResult, type TwinRule, type TwinTable} from "@/lib/twin-csv";
import {downloadBrowserBlob} from "@/lib/download-browser-file";

export function TwinPanel({isEn=false,onClose}:{isEn?:boolean;onClose?:()=>void}) {
  const t=(en:string,ru:string)=>isEn?en:ru;
  const [table,setTable]=useState<TwinTable|null>(null),[busy,setBusy]=useState(false);
  const [kind,setKind]=useState<TwinRule["kind"]>("duplicate"),[cols,setCols]=useState([0,1,2,-1]);
  const [result,setResult]=useState<TwinResult|null>(null),[error,setError]=useState("");
  const request=useRef(0);
  useEffect(()=>{
    const clear=()=>{request.current++;setTable(null);setResult(null);setError("");setBusy(false);};
    window.addEventListener("pagehide",clear);
    return ()=>{request.current++;window.removeEventListener("pagehide",clear);};
  },[]);
  const reset=()=>{request.current++;setTable(null);setError("");setBusy(false);setResult(null);};
  const err=(e:unknown)=>{
    switch(e instanceof TwinError?e.code:"format"){
      case "limits": return t("Limit: 1 MiB, 5,000 rows, 64 columns, 100,000 cells.","Лимит: 1 МиБ, 5000 строк, 64 столбца и 100 000 ячеек.");
      case "columns": return t("Choose a different column for each field.","Выберите отдельный столбец для каждого поля.");
      case "unsupported": return t("No rows fit this rule. Check the columns and format.","Ни одна строка не подходит под условия проверки. Проверьте столбцы и формат.");
      case "clean": return t("No such issue found in the rows that could be checked. No twin created.","В строках, которые удалось проверить, такая ошибка не найдена. Двойник не создан.");
      case "verification": return t("The synthetic file did not pass verification. Nothing to download.","Двойник не прошёл проверку. Скачивание недоступно.");
      default:return t("Use a UTF-8 CSV with a header, an equal number of columns and a single delimiter (comma, semicolon or tab).","Нужен CSV в UTF-8 с заголовком, одинаковым числом полей и одним разделителем: запятая, точка с запятой или табуляция.");
    }
  };
  const load=async(file:File)=>{
    reset();const id=request.current;
    setBusy(true);setKind("duplicate");setCols([0,1,2,-1]);
    try {
      if(file.size>TWIN_MAX_BYTES)throw new TwinError("limits");
      const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if(request.current!==id)return;
      setTable(parseTwinCsv(text));
    }catch(e){if(request.current===id)setError(err(e));}
    finally{if(request.current===id)setBusy(false);}
  };
  const cls="w-full min-w-0 rounded-lg border border-border bg-background px-2 py-1.5 text-sm";
  const btn="min-h-9 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted";
  const picker=(label:string,slot:number,optional=false)=>(
    <label key={slot} className="grid min-w-0 gap-1 text-xs">{label}
      <select className={cls} value={cols[slot] < (table?.headers.length??0)?cols[slot]:-1} onChange={e=>{
        const i=Number(e.currentTarget.value);setCols(old=>old.map((v,k)=>k===slot?i:v));setError("");setResult(null);
      }}>
        <option value={-1}>{optional?t("One day only","Только один день"):t("Choose a column","Выберите столбец")}</option>
        {table?.headers.map((h,i)=><option key={i} value={i}>{i+1}. {h.slice(0,80)}</option>)}
      </select>
    </label>
  );
  return <section aria-label="IGseek Twin" className="my-3 grid min-w-0 max-w-full gap-3 rounded-xl border border-border bg-background p-3 text-sm text-foreground"
    onDragOver={e=>{e.preventDefault();e.stopPropagation();}} onDrop={e=>{e.preventDefault();e.stopPropagation();}}
    onPaste={e=>{e.preventDefault();e.stopPropagation();}}>
    <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">IGseek Twin</h3>
      {onClose&&<button type="button" className={btn} onClick={()=>{reset();onClose();}}>{t("Close","Закрыть")}</button>}</div>
    <p>{t("Create a small synthetic CSV that reproduces one issue. Select the original only here, not with the chat paperclip: this picker reads it on this device and does not send it to the model or Library.","Создайте маленький CSV c вымышленными данными и одной такой же ошибкой. Выберите исходник именно здесь, не скрепкой чата: этот выбор читает его на устройстве, без отправки модели или в Библиотеку.")}</p>
    <label className="grid gap-1 font-medium">{t("Select local CSV (up to 1 MiB)","Выбрать локальный CSV (до 1 МиБ)")}
      <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" className={cls}
        onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void load(file);}} /></label>
    {busy&&<p role="status">{t("Reading locally…","Читаю на устройстве…")}</p>}
    {table&&<>
      <p className="text-xs text-muted-foreground">{t("Rows","Строк")}: {table.rows.length} · {t("Columns","Столбцов")}: {table.headers.length}</p>
      <label className="grid gap-1 text-xs">{t("What needs to be reproduced?","Какую ошибку воспроизвести?")}
        <select className={cls} value={kind} onChange={e=>{setKind(e.currentTarget.value as TwinRule["kind"]);setCols([0,1,2,-1]);setResult(null);setError("");}}>
          <option value="duplicate">{t("Duplicate key","Повторяющийся ключ")}</option>
          <option value="overlap">{t("Overlapping bookings","Пересечение бронирований")}</option>
          <option value="total">{t("Incorrect total","Неверная сумма")}</option>
        </select></label>
      <div className="grid min-w-0 gap-2">
        {kind==="duplicate"?picker(t("Key column (exact text, ignoring surrounding whitespace)","Ключ (текст без пробелов по краям)"),0):kind==="total"?<>
          {picker(t("Quantity (whole non-negative number)","Количество (целое неотрицательное)"),0)}
          {picker(t("Unit price","Цена единицы"),1)}{picker(t("Line total (quantity × price)","Сумма (количество × цена)"),2)}
          <small>{t("Prices: non-negative decimal values, up to 2 decimal places, no grouping, discounts or tax adjustments.","Цены: неотрицательные, до двух знаков после запятой, без разделителей тысяч, скидок и налоговых поправок.")}</small>
        </>:<>
          {picker(t("Resource","Ресурс"),0)}{picker(t("Start time (HH:MM)","Начало (ЧЧ:ММ)"),1)}
          {picker(t("End time (HH:MM, same day)","Конец (ЧЧ:ММ, в тот же день)"),2)}
          {picker(t("Date / day column if multiple days","Столбец даты / дня, если дней несколько"),3,true)}
          <small>{t("End-to-start contact is not a clash. Overnight entries are unsupported.","Стыкующиеся интервалы не считаются конфликтом. Переход через полночь не поддерживается.")}</small>
        </>}
      </div>
      <div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={()=>{
        setError("");setResult(null);
        const rule:TwinRule=kind==="duplicate"?{kind,key:cols[0]}:kind==="total"?{kind,quantity:cols[0],price:cols[1],total:cols[2]}:
          {kind,resource:cols[0],start:cols[1],end:cols[2],...(cols[3]>=0?{day:cols[3]}:{})};
        try{setResult(buildTwin(table,rule));}catch(e){setError(err(e));}
      }}>{t("Generate and verify","Создать и проверить")}</button>
      <button type="button" className={btn} onClick={reset}>{t("Clear","Очистить")}</button></div>
    </>}
    {error&&<p role="alert">{error}</p>}
    {result&&<div className="grid min-w-0 gap-2" aria-live="polite">
      <strong>{t("Verified Twin:","Проверенный двойник:")} {result.twinRows} {t("data row(s)","стр. данных")}</strong>
      <div>{t("Rows flagged in original","Строк с выбранной ошибкой в оригинале")}: {result.before}. {t("Skipped (missing / unsupported fields)","Пропущено (пустые / неподдерживаемые поля)")}: {result.skipped}. {t("Flagged after reading the generated CSV","Строк с ошибкой после повторного чтения нового CSV")}: {result.after}.</div>
      <pre className="max-w-full overflow-x-auto rounded-lg bg-muted p-2 text-xs" dir="ltr">{result.csv.trimEnd()}</pre>
      <small>{t("Only the chosen defect is reproduced; the original schema and other errors are not preserved. Review before sharing: the example still reveals the type of problem.","Воспроизведена только выбранная ошибка, а не структура всего файла. Проверьте перед передачей: пример всё ещё раскрывает тип проблемы.")}</small>
      <button type="button" className={btn} onClick={()=>downloadBrowserBlob("igseek-twin.csv",new Blob([result.csv],{type:"text/csv;charset=utf-8"}))}>{t("Download synthetic CSV","Скачать синтетический CSV")}</button>
    </div>}
  </section>;
}
