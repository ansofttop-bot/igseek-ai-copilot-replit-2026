import { phoneProposal, type PhoneFrame, type PhoneProposal } from "./phone-apps.ts";
import { controlKind, type PhoneTrace } from "./phone-run.ts";

const fold=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/ё/gu,"е").replace(/\s+/gu," ").trim();
const quoted=/«[^»]*(?:»|$)|"[^"]*(?:"|$)|“[^”]*(?:”|$)|`[^`]*(?:`|$)/gu;
const separator=/(?:[,;.!?]\s*|\s+)(?:(?:и(?: затем| потом)?|а затем|затем|потом|and(?: then)?|then)\s+)?(?=(?:откро|зайд|выйд|выш|верни|найд|введ|набери|выбери|отправ|нажм|прокрут|прочит|покаж|проверь|завед|перейд|open|go back|exit|tap|select|type|find|send|verify|check|scroll|read|start|удерж|свайп|коснись|пройди|зажми|проведи|hold|swipe|press))/giu;

// Keep quoted labels and literal text intact. Never interpret commands from a row.
export function objectives(goal:string):string[] {
  const s=goal.replace(/^IGseek Action:\s*/iu,"").replace(/\nПриложение: [^\n]+\. Продолжай с текущего состояния\.$/u,"");
  const mask=s.replace(quoted,t=>" ".repeat(t.length));
  const out:string[]=[];
  let from=0;
  for(const m of mask.matchAll(separator)){
    if(out.length===11)break;
    const next=m.index!+m[0].length;
    // A whitespace mask can include the previous quote. Keep that quote in its clause.
    const tail=s.slice(from,next).replace(/(?:[,;.!?]\s*|\s+)(?:(?:и(?: затем| потом)?|а затем|затем|потом|and(?: then)?|then)\s+)?$/iu,"").trim();
    if(tail)out.push(tail);
    from=next;
  }
  if(s.slice(from).trim())out.push(s.slice(from).trim());
  return out;
}

export function isLoading(frame:PhoneFrame):boolean {
  return frame.rows.some(r=>r.role==="ProgressBar" ||
    /^(?:загрузка|загружаю|подождите|обновление|loading|please wait|updating)[.… ]*$/iu.test(r.label)) &&
    !frame.rows.some(r=>r.actions.includes("type") ||
      (r.actions.includes("tap") && controlKind(r.label)!=="back" && !/^(?:cancel|отмена)$/iu.test(r.label)));
}

// Fast path for an ordered sequence of exact commands, across any app. Stop at
// the first ambiguous clause and defer to the model. No inferred destinations.
export function exactNext(screen:PhoneFrame,goal:string,parts:string[],trace?:PhoneTrace):PhoneProposal|null {
  if (!screen.progress || !trace || screen.steps!==trace.recent.length) return null;
  const tasks=[...parts];
  const launch=tasks[0]?.match(/^(?:открой|запусти|зайди в|open|launch|в|in)\s+(?:(?:приложени[еи]|the app|app)\s+)?[«"]?([^»"]+?)[»"]?$/iu);
  if(launch && fold(launch[1])===fold(screen.app))tasks.shift();
  else if(tasks.length)tasks[0]=tasks[0].replace(/^(?:в|in)\s+(?:(?:приложении|the app)\s+)?(.+?)[:,]?\s+(?=(?:нажми|выбери|введи|tap|select|type)\s+)/iu,
    (raw,app:string)=>fold(app)===fold(screen.app)?"":raw);

  for (const [i,task] of tasks.entries()) {
    const tap=task.match(/^(?:нажми|выбери|открой раздел|tap|select|open section)\s+(?:(?:на|кнопку|пункт|button|the)\s+)*[«"“]?([\p{L}\p{N} _-]{2,70})[»"”]?[.!?]*$/iu);
    const type=task.match(/^(?:введи|набери|напечатай|type|enter)\s+(?:(?:текст|text)\s*[: ]\s*)?(?:«([^»]{1,100})»|"([^"]{1,100})"|“([^”]{1,100})”)[.!?]*$/iu);
    if(!tap && !type)return null;
    const text=tap ? tap[1].trim() : (type![1]||type![2]||type![3]);
    const op=tap?"tap":"type";
    const old=trace.recent[i];
    if(old) {
      if(old.outcome!=="accepted" || old.op!==op || !old.match || fold(old.match)!==fold(text))return null;
      continue;
    }
    if(tap && controlKind(text)==="submit")return null;
    const matches=screen.rows.filter(row=>row.checked===undefined && row.actions.includes(op) &&
      (!tap || fold(row.label)===fold(text)));
    if(matches.length!==1)return null;
    return phoneProposal(tap ? {op,id:matches[0].id} : {op,id:matches[0].id,text},screen,goal);
  }
  return null;
}

// History is a guard and a planning hint. Only a fresh Android screen can
// grant an operation. No re-submission to resolve uncertain delivery.
export function replay(step:PhoneProposal,screen:PhoneFrame,trace?:PhoneTrace):boolean {
  if (!trace || !("id" in step))return false;
  if (step.op==="compose") return trace.questions.some(q=>fold(q)===fold(step.text));
  if (step.op==="type") return trace.recent.some(x=>x.op==="type" && x.outcome==="accepted" && x.match===step.text);
  if (step.op!=="tap" && step.op!=="gesture")return false;
  const row=screen.rows[step.id];
  const target=controlKind(row.label);
  if (target==="submit")return trace.recent.some(x=>x.target==="submit" && x.outcome==="accepted");
  if(step.op==="gesture")return false; // Spatial retries also require a fresh native stability check.
  const last=trace.recent.at(-1);
  return !!last && last.op==="tap" && last.outcome==="accepted" && !last.changed &&
    ((target!=="other" && target===last.target) || (last.match!==undefined && fold(last.match)===fold(row.label)));
}
