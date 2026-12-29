import { useMemo, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Check, X } from "lucide-react";
import {
  TEACH_LIMITS, analyzeTeachback, confirmTeachRule, formatTeachRule, gradeTeachPrediction, predictTeachback,
  type TeachCard, type TeachConfirmation, type TeachPrediction,
} from "@/lib/teachback";

type Props = {ru:boolean; close:()=>void; restoreFocus:()=>void};
type Schema = {title:string; fields:string[]; labels:[string,string]};
type Localize = (en:string, ru:string)=>string;
const ring=" focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]";
const button="inline-flex min-h-11 min-w-0 max-w-full items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-medium leading-snug hover:bg-muted disabled:opacity-45 [overflow-wrap:anywhere]"+ring;
const primary=button+" border-transparent bg-foreground text-background hover:bg-foreground/90";
const input="mt-1 block w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground sm:text-sm"+ring;
const hint="text-sm leading-snug text-muted-foreground";
const panel="min-w-0 space-y-3 rounded-2xl border border-border p-3 sm:p-4 [overflow-wrap:anywhere]";
function Action({id,children,onClick,disabled=false,main=false,...rest}:{id?:string;children:ReactNode;onClick:()=>void;disabled?:boolean; main?:boolean;'aria-expanded'?:boolean}){
  return <button type="button" data-testid={id} className={main?primary:button} onClick={onClick} disabled={disabled} {...rest}>{children}</button>;
}
function Text({id,label,value,set,max=64,placeholder}:{id:string;label:string;value:string;set:(s:string)=>void;max?:number;placeholder?:string}){
  return <label className="block min-w-0 text-sm font-medium">{label}<input data-testid={id} className={input} value={value} onChange={e=>set(e.target.value)} maxLength={max} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={placeholder}/></label>;
}
function SchemaEditor({initial,save,cancel,l}:{initial:Schema;save:(s:Schema)=>void;cancel?:()=>void;l:Localize}){
  const [s,set]=useState(initial);
  const trimmed:Schema={title:s.title.trim(),fields:s.fields.map(x=>x.trim().normalize("NFC")),labels:[s.labels[0].trim().normalize("NFC"),s.labels[1].trim().normalize("NFC")]};
  const valid=!!trimmed.title && trimmed.labels.every(Boolean) && trimmed.labels[0].toLowerCase()!==trimmed.labels[1].toLowerCase()
    && trimmed.fields.every(Boolean) && new Set(trimmed.fields.map(f=>f.toLowerCase())).size===trimmed.fields.length;
  return <section className={panel} data-testid="tb-setup"><h3 className="font-semibold">{l("1 · What decision will you teach?","1 · Какому решению обучим?")}</h3>
    <Text id="tb-task" label={l("Decision","Задача")} value={s.title} set={title=>set({...s,title})} placeholder={l("Which requests should I take?","Какие заявки брать в работу?")}/>
    <div className="grid gap-3 sm:grid-cols-2">{s.labels.map((v,i)=><Text key={i} id={'tb-label-'+i} label={i===0?l("Positive decision","Положительное решение"):l("Other decision","Альтернатива")} value={v} max={40} set={x=>set({...s,labels:i===0?[x,s.labels[1]]:[s.labels[0],x]})}/>)}</div>
    <p className={hint}>{l("Choose 2–4 things you can answer yes or no about each card. Only these answers count, never its title.","Выбери 2–4 признака, о которых можно сказать «да» или «нет». Учитываются только они, а не заголовок карточки.")}</p>
    <div className="grid gap-3 sm:grid-cols-2">{s.fields.map((v,i)=><Text key={i} id={'tb-field-'+i} label={l("Attribute ","Признак ")+(i+1)} value={v} max={40} placeholder={i===0?l("Has a deadline?","Есть дедлайн?"):i===1?l("Scope is clear?","Понятен объём?"):undefined} set={x=>set({...s,fields:s.fields.map((f,j)=>j===i?x:f)})}/>)}</div>
    <div className="flex flex-wrap gap-2">{s.fields.length<4 && <Action id="tb-more-field" onClick={()=>set({...s,fields:[...s.fields,""]})}>{l("+ Attribute","+ Признак")}</Action>}{s.fields.length>2 && <Action id="tb-less-field" onClick={()=>set({...s,fields:s.fields.slice(0,-1)})}>{l("Remove last","Убрать последний")}</Action>}</div>
    <p className={hint}>{l("Give the attributes and the two decisions distinct names.","У признаков должны быть разные названия, у двух решений тоже.")}</p>
    <div className="flex flex-wrap gap-2"><Action main id="tb-start" disabled={!valid} onClick={()=>save(trimmed)}>{l("Start lesson","Начать урок")}</Action>{cancel&&<Action onClick={cancel}>{l("Cancel","Отмена")}</Action>}</div>
  </section>;
}
type Entry={id?:string;title:string;values:(boolean|null)[];holdout:boolean};
function CardEditor({draft,set,save,cancel,fields,l}:{draft:Entry;set:(d:Entry)=>void;save:()=>void;cancel:()=>void;fields:string[];l:Localize}){
  return <section className={panel} data-testid="tb-editor"><h3 className="font-semibold">{draft.holdout?l("Reserved test card","Отдельная проверочная карточка"):l("Training card","Учебная карточка")}</h3>
    <Text id="tb-card-title" label={l("Card title","Название карточки")} placeholder={l("A real example from your day","Свой пример из жизни")} value={draft.title} max={100} set={v=>set({...draft,title:v})}/>
    <div className="grid gap-2 sm:grid-cols-2">{fields.map((f,i)=><fieldset key={i} className="min-w-0"><legend className="mb-1 text-sm font-medium">{f}</legend><div className="flex flex-wrap gap-1">{[true,false].map(v=><button type="button" key={String(v)} aria-pressed={draft.values[i]===v} data-testid={'tb-v-'+i+'-'+Number(v)} className={(draft.values[i]===v?primary:button)} onClick={()=>set({...draft,values:draft.values.map((b,j)=>j===i?v:b)})}>{draft.values[i]===v&&<Check size={14} aria-hidden="true"/>}{v?l("Yes","Да"):l("No","Нет")}</button>)}</div></fieldset>)}</div>
    <p className={hint}>{draft.holdout?l("Kept out of learning. Don’t supply the correct decision until the prediction is on screen.","Не участвует в подборе правила. Укажи своё решение только после прогноза."):l("Add without a decision first. Teachback can then pick the most informative card.","Сначала добавь без решения. Затем Ученик выберет самую полезную карточку для вопроса.")}</p>
    <div className="flex flex-wrap gap-2"><Action id="tb-save-card" main disabled={!draft.title.trim()||draft.values.some(v=>v===null)} onClick={save}>{l("Save card","Сохранить карточку")}</Action><Action onClick={cancel}>{l("Cancel","Отмена")}</Action></div>
  </section>;
}
export default function TeachbackStudio({ru,close,restoreFocus}:Props){
  const l:Localize=(en,rus)=>ru?rus:en;
  const emptySchema=():Schema=>({title:"",fields:["",""],labels:[l("Take","Взять"),l("Defer","Отложить")]});
  const [schema,setSchema]=useState<Schema|null>(null),[setupSeed,setSeed]=useState<Schema>(emptySchema);
  const [resetting,setResetting]=useState(false),[cards,setCards]=useState<TeachCard[]>([]);
  const [draft,setDraft]=useState<Entry|null>(null),[pool,setPool]=useState(false);
  const [choice,choose]=useState(""),[confirmation,confirm]=useState<TeachConfirmation|null>(null);
  const [prediction,predict]=useState<TeachPrediction|null>(null),[verdict,setVerdict]=useState<boolean|null>(null);
  const [notice,setNotice]=useState("");
  const heading=useRef<HTMLHeadingElement>(null),body=useRef<HTMLDivElement>(null),seq=useRef(0);
  const analysis=useMemo(()=>analyzeTeachback(schema?.fields??[],cards),[schema,cards]);
  const next=cards.find(c=>c.id===analysis.nextCardId),holdouts=cards.filter(c=>c.holdout);
  const pick=analysis.rules.find(r=>r.id===choice)??(analysis.rules.length===1?analysis.rules[0]:null);
  const fmt=(r:typeof analysis.rules[number])=>formatTeachRule(r,schema!.fields,ru?"ru":"en");
  const label=(bit:boolean)=>schema!.labels[bit?0:1];
  const yn=(v:boolean)=>v?l("yes","да"):l("no","нет");
  const describe=(v:readonly boolean[])=>schema!.fields.map((f,i)=>f+": "+yn(v[i])).join(" · ");
  const focus=(id:string)=>requestAnimationFrame(()=>body.current?.querySelector<HTMLElement>('[data-testid="'+id+'"]')?.focus());
  const resetChecks=()=>{choose("");confirm(null);predict(null);setVerdict(null);};
  const commit=(all:TeachCard[],message:string)=>{resetChecks();setCards(all);setNotice(message);};
  const mark=(id:string,val:boolean|null,skip=false)=>commit(cards.map(c=>c.id===id?{...c,label:val,skipped:skip}:c),skip?l("Skipped. You can return to it in All cards.","Пропущено. Карточка осталась в списке."):l("Your decision has been recorded for this lesson.","Решение учтено в этом уроке."));
  function edit(holdout:boolean,c?:TeachCard,values?:boolean[]){
    resetChecks();setNotice("");setDraft({id:c?.id,title:c?.title??"",values:c?[...c.values]:values?[...values]:schema!.fields.map(()=>null),holdout});focus("tb-card-title");
  }
  function save(){
    if(!schema||!draft||!draft.title.trim()||draft.values.some(v=>typeof v!=="boolean")||(!draft.id&&cards.length>=TEACH_LIMITS.maxCards))return;
    const c:TeachCard={id:draft.id??"c"+(++seq.current),title:draft.title.trim(),values:draft.values as boolean[],holdout:draft.holdout,label:null,skipped:false};
    commit(draft.id?cards.map(o=>o.id===draft.id?c:o):[...cards,c],draft.id?l("Card updated. Please label the edited example again.","Карточка изменена. Учебный пример нужно разметить заново."):l("Card added.","Карточка добавлена."));
    setDraft(null);focus("tb-add-"+(c.holdout?"holdout":"train"));
  }
  function reset(){
    if(schema)setSeed({...schema,fields:[...schema.fields],labels:[...schema.labels]});
    setSchema(null);setCards([]);setPool(false);setDraft(null);setResetting(false);resetChecks();setNotice("");seq.current=0;focus("tb-task");
  }
  function showPrediction(id:string){
    if(!schema)return;
    const p=predictTeachback(schema.fields,cards,id,confirmation);
    predict(p);setVerdict(null);setNotice("");focus("tb-prediction");
  }
  const graded=prediction&&verdict!==null&&schema?gradeTeachPrediction(schema.fields,cards,prediction,verdict):null;
  return <Dialog.Root open onOpenChange={v=>{if(!v)close();}}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55"/>
    <Dialog.Content data-tool-window="" data-testid="tb-studio" onOpenAutoFocus={e=>{e.preventDefault();heading.current?.focus();}} onCloseAutoFocus={e=>{e.preventDefault();restoreFocus();}}
      onPaste={e=>e.stopPropagation()} onDragOver={e=>e.stopPropagation()} onDrop={e=>e.stopPropagation()}
      className="fixed inset-x-0 bottom-0 z-[81] mx-auto flex max-h-[94dvh] w-full max-w-[43rem] min-w-0 flex-col overflow-hidden rounded-t-[1.5rem] border border-border bg-background text-foreground shadow-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[min(94vw,43rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-3 sm:px-5">
        <Dialog.Title ref={heading} data-testid="tb-heading" tabIndex={-1} className="flex min-w-0 items-center gap-2 font-semibold outline-none"><BookOpen size={19} aria-hidden="true" className="shrink-0 text-[var(--brand)]"/>{l("IGseek Teachback","IGseek Ученик")}</Dialog.Title>
        <Dialog.Close asChild><button type="button" className={button+" shrink-0"} aria-label={l("Close lesson","Закрыть урок")}><X aria-hidden="true" size={17}/></button></Dialog.Close>
      </header>
      <div ref={body} className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5 [overflow-wrap:anywhere]">
        <Dialog.Description className={hint}>{l("Teach a decision using your own cards. This lesson stays in this window. No model calls, weight updates or chat history; closing discards it.","Научи Ученика принимать решение на своих карточках. Урок остаётся в этом окне: без вызовов модели, изменения её весов и записи в чат. При закрытии всё исчезнет.")}</Dialog.Description>
        {!schema?<SchemaEditor initial={setupSeed} l={l} save={s=>{setSchema(s);setNotice("");focus("tb-add-train");}}/>:<>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 text-lg font-semibold">{schema.title}</h3><Action id="tb-reset" onClick={()=>setResetting(v=>!v)}>{l("Change task","Изменить задачу")}</Action></div>
          {resetting&&<div className={panel} data-testid="tb-reset-warning"><p>{l("Changing the task clears all cards and test results. Continue?","При изменении задачи все карточки и результаты проверки будут удалены. Продолжить?")}</p><div className="flex flex-wrap gap-2"><Action id="tb-reset-confirm" onClick={reset}>{l("Clear and edit","Очистить и изменить")}</Action><Action onClick={()=>setResetting(false)}>{l("Keep lesson","Оставить урок")}</Action></div></div>}
          <section className={panel}><h3 className="font-semibold">{l("2 · Your deck","2 · Твои карточки")}</h3><p className={hint}>{l("Add examples you would actually decide on. Set aside at least one test card before choosing a rule.","Добавь примеры из своей задачи. Перед выбором правила отложи хотя бы одну карточку для проверки.")}</p>
            <div className="flex flex-wrap gap-2"><Action id="tb-add-train" main disabled={!!draft||cards.length>=TEACH_LIMITS.maxCards} onClick={()=>edit(false)}>{l("+ Training card","+ Учебная")}</Action><Action id="tb-add-holdout" disabled={!!draft||cards.length>=TEACH_LIMITS.maxCards} onClick={()=>edit(true)}>{l("+ Test card","+ Проверочная")}</Action></div>
            <p className={hint}>{l("Training: ","Учебных: ")}{cards.length-holdouts.length} · {l("Reserved: ","Проверочных: ")}{holdouts.length} · {cards.length}/{TEACH_LIMITS.maxCards}</p>
          </section>
          {draft&&<CardEditor draft={draft} set={setDraft} save={save} cancel={()=>{setDraft(null);focus("tb-add-"+(draft.holdout?"holdout":"train"));}} fields={schema.fields} l={l}/>}
          {!!cards.length&&<section className={panel}><Action id="tb-all" aria-expanded={pool} onClick={()=>setPool(v=>!v)}>{l("All cards","Все карточки")} ({cards.length})</Action>
            {pool&&<ul className="space-y-2">{cards.map(c=><li data-testid={'tb-row-'+c.id} key={c.id} className="min-w-0 space-y-1 border-t border-border pt-2"><h4 className="text-sm font-semibold">{c.title}</h4>
              <p className={hint}>{describe(c.values)}</p><p className="text-sm">{c.holdout?l("Reserved for testing","Отложена для проверки"):c.label!==null?l("Your decision: ","Твоё решение: ")+label(c.label):c.skipped?l("Skipped","Пропущена"):l("Not labeled","Нет решения")}</p>
              <div className="flex flex-wrap gap-1">{!c.holdout&&[true,false].map(v=><Action key={String(v)} id={'tb-mark-'+c.id+'-'+Number(v)} disabled={c.label===v} onClick={()=>mark(c.id,v)}>{label(v)}</Action>)}<Action disabled={!!draft} id={'tb-edit-'+c.id} onClick={()=>edit(c.holdout,c)}>{l("Edit card","Изменить")}</Action><Action disabled={!!draft} id={'tb-delete-'+c.id} onClick={()=>commit(cards.filter(o=>o.id!==c.id),l("Card removed.","Карточка удалена."))}>{l("Remove","Убрать")}</Action></div>
            </li>)}</ul>}
          </section>}
          {!!cards.length&&<section className={panel} data-testid="tb-analysis"><h3 className="font-semibold">{l("3 · Teach by deciding","3 · Покажи, как ты решаешь")}</h3>
            <p className={hint}>{l("Rule vocabulary: one attribute, or two joined by AND / OR, including their opposites.","Правила состоят из одного признака или двух через «и» / «или», в том числе с отрицанием.")}</p>
            {analysis.evidenceCount>0&&<p data-testid="tb-count" className="text-sm font-medium">{l("Compatible rules: ","Подходящих правил: ")}{analysis.rules.length} · {l("Distinct labeled combinations: ","Размеченных сочетаний: ")}{analysis.evidenceCount}</p>}
            {analysis.conflictIds.length>0?<div data-testid="tb-conflict" role="status"><p className="font-semibold">{l("Same answers, opposite decisions","Одинаковые признаки, разные решения")}</p><p className={hint}>{analysis.conflictIds.map(id=>cards.find(c=>c.id===id)?.title).join(" · ")}</p><Action onClick={()=>{setPool(true);focus("tb-edit-"+analysis.conflictIds[0]);}}>{l("Review those cards","Проверить эти карточки")}</Action></div>
            :!analysis.rules.length?<p data-testid="tb-outside" role="status">{l("None of the available rules describes these examples. Review your labels or choose different attributes.","Ни одно из доступных правил не описывает эти примеры. Проверь решения или выбери другие признаки.")}</p>
            :next&&analysis.split?<div className="space-y-2" data-testid="tb-next"><p className={hint}>{l("The rules disagree on this card:","На этой карточке правила расходятся:")}</p><h4 className="font-semibold">{next.title}</h4><p className={hint}>{describe(next.values)}</p><p className="text-sm">{fmt(analysis.split.yes)} → {label(true)}<br/>{fmt(analysis.split.no)} → {label(false)}</p>
              <div className="flex flex-wrap gap-2">{[true,false].map(v=><Action id={'tb-next-'+Number(v)} key={String(v)} main={v} onClick={()=>mark(next.id,v)}>{label(v)}</Action>)}<Action id="tb-skip" onClick={()=>mark(next.id,null,true)}>{l("Skip","Пропустить")}</Action></div></div>
            :analysis.rules.length>1&&analysis.evidenceCount>0?<div className="space-y-2" data-testid="tb-ambiguous"><p>{l("Several rules fit. The available training cards don’t distinguish them.","Подходят несколько правил. Оставшиеся учебные карточки не позволяют их различить.")}</p>{analysis.suggestedValues&&<><p className={hint}>{l("A hypothetical example that would help: ","Поможет гипотетический пример: ")}{describe(analysis.suggestedValues)}</p><Action id="tb-suggest" disabled={!!draft} onClick={()=>edit(false,undefined,analysis.suggestedValues!)}>{l("Name a card with these answers","Назвать карточку с такими признаками")}</Action></>}</div>
            :analysis.rules.length===1?<p data-testid="tb-unique">{l("Only one rule in this vocabulary fits your examples.","Твоим примерам соответствует одно правило из доступного набора.")}</p>:<p className={hint}>{l("Add a training card to begin.","Для начала добавь учебную карточку.")}</p>}
          </section>}
          {analysis.evidenceCount>0&&analysis.rules.length>0&&<section className={panel} data-testid="tb-test"><h3 className="font-semibold">{l("4 · Test the decision","4 · Проверь решение")}</h3>
            <p className={hint}>{l("Choose the rule you mean, then reveal a prediction before saying what you would do. Edits invalidate the choice and test.","Выбери своё правило. Сначала увидишь прогноз, затем отметишь, как решил бы сам. При изменениях выбор и результат сбрасываются.")}</p>
            <label className="block text-sm font-medium">{l("Choose ","Решение «")}{schema.labels[0]}{l(" if…","», если…")}<select className={input} data-testid="tb-rule" value={pick?.id??""} onChange={e=>{choose(e.target.value);confirm(null);predict(null);setVerdict(null);setNotice("");}}>{analysis.rules.length>1&&<option value="">{l("Choose, or compare without choosing","Выбрать или сравнить без выбора")}</option>}{analysis.rules.map(r=><option key={r.id} value={r.id}>{fmt(r)}</option>)}</select></label>
            <Action id="tb-confirm" disabled={!pick||confirmation?.ruleId===pick.id} main onClick={()=>{if(!pick)return;confirm(confirmTeachRule(analysis,pick.id));predict(null);setVerdict(null);setNotice(l("Your rule is locked for this test.","Твоё правило зафиксировано для проверки."));}}>{confirmation?l("Rule confirmed","Правило подтверждено"):l("Confirm this rule","Подтвердить правило")}</Action>
            {!holdouts.length?<p className={hint}>{l("Add a separate test card in Your deck. It won’t count as a training example.","Добавь отдельную проверочную карточку в набор. Она не станет учебным примером.")}</p>:
            <div className="space-y-2">{holdouts.map(c=><div key={c.id} className="space-y-1 border-t border-border pt-2"><h4 className="text-sm font-semibold">{c.title}</h4><p className={hint}>{describe(c.values)}</p><Action id={'tb-predict-'+c.id} disabled={!!draft} onClick={()=>showPrediction(c.id)}>{confirmation?l("Reveal prediction","Показать прогноз"):l("Compare rules","Сравнить правила")}</Action></div>)}</div>}
            {prediction&&<div data-testid="tb-prediction" tabIndex={-1} role="status" className="space-y-2 rounded-xl bg-muted p-3 outline-none"><p className="text-xs font-medium">{cards.find(c=>c.id===prediction.cardId)?.title} · {prediction.seenCombination?l("Repeat: this combination appeared in training","Повтор: такое сочетание уже встречалось при обучении"):l("New combination, not used in training","Новое сочетание, которого не было в обучении")}</p>
              <p className="font-semibold">{prediction.decision===null?l("No prediction: the rules disagree.","Нет прогноза: правила расходятся."):l("Prediction: ","Прогноз: ")+label(prediction.decision)}</p>
              <p className={hint}>{prediction.ruleId?l("Based on the rule you confirmed.","По подтверждённому тобой правилу."):prediction.agreement?l("All remaining rules agree on this card; the rule itself hasn’t been confirmed.","Все оставшиеся правила согласны на этой карточке. Само правило не подтверждено."):l("Label a distinguishing training card, or explicitly choose a rule.","Разметь различающую учебную карточку или явно выбери правило.")}</p>
              {prediction.decision!==null&&(graded?<p className="text-sm font-semibold" data-testid="tb-verdict">{graded.matches?l("Matched your decision.","Совпало с твоим решением."):l("Different from your decision.","Не совпало с твоим решением.")} {l("This is one test, not a quality score.","Это один пример, а не оценка качества.")}</p>:<div><h4 className="mb-1 text-sm font-medium">{l("What would you actually do?","Как ты решил бы на самом деле?")}</h4><div className="flex flex-wrap gap-2">{[true,false].map(v=><Action key={String(v)} id={'tb-verdict-'+Number(v)} onClick={()=>setVerdict(v)}>{label(v)}</Action>)}</div></div>)}
            </div>}
          </section>}
        </>}
        <p role="status" aria-live="polite" className={hint}>{notice}</p>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
