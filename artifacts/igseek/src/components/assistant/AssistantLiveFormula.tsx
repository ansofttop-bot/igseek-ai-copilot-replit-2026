import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle} from "@/components/ui/dialog";
import {X,Calculator} from "lucide-react";
import {FORMULA_LIMITS as L,calculateFormula,displayFormula,initialFormulaValues,validFormulaSource,validateLiveFormula,type LiveFormula,type ValueResult} from "@/lib/live-formula";
import "./assistant-live-formula.css";
import {AssistantInlineTool} from "./AssistantInlineTool";
type Props={open:boolean;onOpenChange:(open:boolean)=>void;en:boolean;inline?:boolean;initialSource?:string;initialFormula?:LiveFormula;
  request:(source:string,locale:"en"|"ru",signal:AbortSignal)=>Promise<unknown>;canAsk:boolean;modelLabel:string;restoreFocus:()=>void};
const local=(en:boolean,a:string,r:string)=>en?a:r;
export function AssistantLiveFormula({open,onOpenChange,en,restoreFocus,inline=false,...props}:Props){
  const title=useRef<HTMLHeadingElement>(null);
  if(inline)return open?<AssistantInlineTool kind="formula" title={local(en,"Live Formula","Живая формула")}
    description={local(en,"Review a calculator, then change its values directly in this chat.","Проверьте калькулятор и меняйте значения прямо в диалоге.")}
    icon={<Calculator size={18}/>} closeLabel={local(en,"Close","Закрыть")} bodyClass="ig-formula"
    onClose={()=>{onOpenChange(false);restoreFocus();}}>
      <Session {...props} en={en} close={()=>onOpenChange(false)} inline/>
    </AssistantInlineTool>:null;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="ig-formula-dialog" onOpenAutoFocus={e=>{e.preventDefault();title.current?.focus({preventScroll:true});}}
      onCloseAutoFocus={e=>{e.preventDefault();restoreFocus();}}>
      <div className="ig-formula">
        <header className="ig-formula-header"><DialogTitle ref={title} tabIndex={-1}>{local(en,"Live Formula","Живая формула")}</DialogTitle>
          <DialogClose asChild><button type="button" className="ig-formula-close" aria-label={local(en,"Close","Закрыть")}><X aria-hidden="true" size={20}/></button></DialogClose>
        </header>
        <DialogDescription>{local(en,"Turn a simple quantities problem into an editable calculator.","Превратите простую задачу с числами в интерактивный калькулятор.")}</DialogDescription>
        {open&&<Session {...props} en={en} close={()=>onOpenChange(false)}/>}
      </div>
    </DialogContent>
  </Dialog>;
}
function Session({en,request,canAsk,close,modelLabel,initialSource,initialFormula,inline=false}:{en:boolean;initialSource?:string;initialFormula?:LiveFormula;inline?:boolean;request:Props["request"];canAsk:boolean;close:()=>void;modelLabel:string}){
  const t=(a:string,r:string)=>local(en,a,r);
  const [source,setSource]=useState(()=>validFormulaSource(initialSource)?initialSource:"");
  const [formula,setFormula]=useState<LiveFormula|null>(()=>initialFormula===undefined?null:validateLiveFormula(source,initialFormula));
  const [values,setValues]=useState<Record<string,string>>(()=>formula?initialFormulaValues(formula):{}),[opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(()=>initialFormula!==undefined&&!formula?t("No valid complete calculator proposal arrived. Try a simpler whole-number problem.","Не получено полное корректное предложение калькулятора. Попробуйте более простую задачу с целыми числами."):"");
  const active=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),reviewHead=useRef<HTMLHeadingElement>(null),openHead=useRef<HTMLHeadingElement>(null);
  const stop=()=>{const was=active.current;active.current=null;was?.abort();if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
  useLayoutEffect(()=>()=>stop(),[]);
  useEffect(()=>{const hide=()=>{stop();setBusy(false);close();};window.addEventListener("pagehide",hide);window.addEventListener("popstate",hide);return()=>{window.removeEventListener("pagehide",hide);window.removeEventListener("popstate",hide);};},[]);
  const reset=()=>{stop();setBusy(false);setFormula(null);setValues({});setOpened(false);setError("");};
  const run=async()=>{
    if(active.current||busy||formula||!canAsk||!validFormulaSource(source))return;
    const captured=source;const ac=new AbortController();active.current=ac;setBusy(true);setError("");
    timer.current=setTimeout(()=>{if(active.current===ac){stop();setBusy(false);setError(t("No complete formula arrived within 24 seconds. No calculator was created.","За 24 секунды формула не пришла. Калькулятор не создан."));}},L.deadlineMs);
    try{
      const data=await request(captured,en?"en":"ru",ac.signal);
      if(ac.signal.aborted||active.current!==ac)return;
      const verified=!!data&&typeof data==="object"&&!Array.isArray(data)&&Object.keys(data).length===1&&Object.hasOwn(data,"formula")?validateLiveFormula(captured,(data as {formula:unknown}).formula):null;
      if(!verified)throw Error("invalid");
      setFormula(verified);setValues(initialFormulaValues(verified));setOpened(false);
    }catch(e){
      if(ac.signal.aborted||active.current!==ac)return;
      const code=e instanceof Error?e.message:"";
      setError(code==="401"?t("Sign in again before sending text.","Перед отправкой текста войдите снова."):code==="429"?t("The request limit was reached. Try later.","Достигнут лимит запросов. Попробуйте позже."):code==="403"?t("This model is unavailable on your plan.","Эта модель недоступна на вашем тарифе."):t("No valid complete calculator proposal arrived. Try a simpler whole-number problem.","Не получено полное корректное предложение калькулятора. Попробуйте более простую задачу с целыми числами."));
    } finally {if(active.current===ac){stop();setBusy(false);}}
  };
  useLayoutEffect(()=>{if(opened)openHead.current?.focus({preventScroll:true});else if(formula)reviewHead.current?.focus({preventScroll:true});},[!!formula,opened]);
  const reason=(r:Extract<ValueResult,{ok:false}>)=>{
    const name=formula?.inputs.find(x=>x.id===r.input)?.label??"";
    return r.reason==="missing"?t("Missing input: ","Нет значения: ")+name:r.reason==="invalid"?t("Invalid whole-number input: ","Некорректное целое значение: ")+name:r.reason==="division"?t("Division requires a positive denominator and nonnegative numerator.","Для деления нужен положительный знаменатель и неотрицательный числитель."):r.reason==="negative"?t("A quantity would become negative.","Получается отрицательное количество."):t("Calculation exceeds the safe numeric limit.","Вычисление превышает безопасный числовой предел.");
  };
  return <>
    <p className="ig-formula-notice">{t("The AI proposes a formula; check its meaning, units and quoted starting values before using it. The calculator performs bounded integer arithmetic, not arbitrary code or verified advice.","ИИ предлагает формулу; перед использованием проверьте её смысл, единицы и исходные значения по цитатам. Калькулятор делает ограниченные вычисления с целыми числами, а не исполняет произвольный код и не даёт проверенных рекомендаций.")}</p>
    {!formula?<form className="ig-formula-panel ig-formula-stack" onSubmit={e=>{e.preventDefault();void run();}}>
      <label htmlFor="ig-formula-source">{t("Describe a quantities problem","Опишите задачу с числами")}</label>
      <textarea id="ig-formula-source" data-testid="formula-source" rows={inline?3:6} maxLength={L.source} value={source} disabled={busy} onChange={e=>{setSource(e.target.value);setError("");}} placeholder={t("23 people need 3 cards each, plus 10 spare; 8 cards per sheet. How many sheets?","23 участника по 3 карточки, 10 запасных, 8 карточек на листе. Сколько листов?")} autoComplete="off"/>
      <p className="ig-formula-muted">{source.length}/{L.source} · <strong>{modelLabel}</strong> · {t("Only this exact text is sent once to the selected model by pressing the button. No conversation, files or memory are included. Your plan and limits apply.","Только этот текст будет один раз отправлен выбранной модели по нажатию. Без диалога, файлов и памяти. Действуют ваш тариф и лимиты.")}</p>
      <button type="submit" className="ig-formula-button ig-formula-primary" disabled={busy||!canAsk||!validFormulaSource(source)}>{t("Generate calculator with AI","Создать калькулятор с ИИ")}</button>
      {busy&&<><p role="status">{t("Proposing a formula…","Предлагаю формулу…")}</p><button type="button" className="ig-formula-button" onClick={()=>{stop();setBusy(false);setError(t("Stopped. No calculator was created.","Остановлено. Калькулятор не создан."));}}>{t("Stop","Остановить")}</button></>}
      {!canAsk&&<p role="status">{t("Finish the current task before starting.","Дождитесь окончания текущей задачи.")}</p>}
      {error&&<p role="alert" className="ig-formula-error">{error}</p>}
    </form>:<>
      <section className="ig-formula-panel ig-formula-stack">
        <h3 ref={opened?openHead:reviewHead} tabIndex={-1}>{opened?formula.title:t("Review the proposed calculator","Проверьте предложенный калькулятор")}</h3>
        {!opened&&<p>{formula.title}</p>}
        <details><summary>{t("Original problem","Исходная задача")}</summary><blockquote><bdi>{source}</bdi></blockquote></details>
        <p className="ig-formula-muted">{t("The source quotes only anchor the stated numbers. Other details might have been missed; units and formulas are proposals, not validated interpretations.","Цитаты подтверждают только наличие указанных чисел. Другие детали могли быть пропущены; единицы и формулы являются предложением, а не проверенной трактовкой.")}</p>
      </section>
      <section className="ig-formula-inputs" aria-label={t("Editable inputs","Изменяемые значения")}>
        {formula.inputs.map(input=>{
          const val=values[input.id]??"";
          const valid=/^\d{1,10}$/.test(val.trim())&&Number(val.trim())<=L.inputMax;
          return <div key={input.id} className="ig-formula-panel ig-formula-stack" data-testid={"formula-input-card-"+input.id}>
            <label htmlFor={"ig-formula-value-"+input.id}>{input.label}{input.unit?" · "+input.unit:""}</label>
            {input.quote?<blockquote><bdi>{input.quote}</bdi></blockquote>:<p className="ig-formula-muted">{t("No exact starting value was found. Enter it yourself.","Точного исходного значения нет. Введите его самостоятельно.")}</p>}
            {opened?<><input id={"ig-formula-value-"+input.id} data-testid={"formula-value-"+input.id} inputMode="numeric" autoComplete="off" type="text" maxLength={14} value={val} onChange={e=>setValues(prev=>({...prev,[input.id]:e.target.value}))}/>
              {!valid&&<p className="ig-formula-muted">{val.trim()?t("Enter a whole number from 0 to 1,000,000,000.","Введите целое число от 0 до 1 000 000 000."):t("Not specified","Не указано")}</p>}</>:<p><strong>{input.initial===null?t("Not specified","Не указано"):input.initial.toLocaleString(en?"en":"ru")}</strong></p>}
          </div>;
        })}
      </section>
      <section className="ig-formula-stack" aria-label={t("Proposed formulas and results","Предложенные формулы и результаты")}>
        {formula.outputs.map((out,i)=>{
          const v=opened?calculateFormula(out.expr,values):null;
          return <article className="ig-formula-panel ig-formula-stack" key={i} data-testid={"formula-output-"+i}>
            <h4>{out.label}</h4>
            <p className="ig-formula-expression">{displayFormula(out.expr,formula.inputs,en)}</p>
            {v&&(v.ok?<p className="ig-formula-result" data-testid={"formula-result-"+i} role="status">{v.value.toLocaleString(en?"en":"ru")} {out.unit}</p>:
              <p data-testid={"formula-result-"+i} role="status">{t("Cannot calculate","Нельзя посчитать")} · {reason(v)}</p>)}
          </article>;
        })}
      </section>
      {!opened?<button type="button" className="ig-formula-button ig-formula-primary" onClick={()=>setOpened(true)}><Calculator aria-hidden="true" size={18}/>{t("Open this calculator","Открыть этот калькулятор")}</button>:
        <section className="ig-formula-panel ig-formula-stack"><p>{t("Change any input. The displayed results update on this device without new AI calls.","Изменяйте любое значение. Результаты пересчитываются на этом устройстве без новых запросов к ИИ.")}</p>
          <button type="button" className="ig-formula-button" onClick={()=>setValues(initialFormulaValues(formula))}>{t("Reset starting values","Сбросить исходные значения")}</button></section>}
      <button type="button" className="ig-formula-button" onClick={()=>{reset();setSource("");}}>{t("New problem (discard calculator)","Новая задача (сбросить калькулятор)")}</button>
    </>}
    <p className="ig-formula-muted">{t("This tool does not save the local calculator or source. Closing discards the session. Generating a new formula sends only the displayed problem to the model.","Инструмент не сохраняет локальный калькулятор и исходник. При закрытии сеанс сбрасывается. Генерация новой формулы передаёт модели только показанную задачу.")}</p>
  </>;
}
