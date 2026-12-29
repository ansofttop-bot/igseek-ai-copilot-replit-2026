/** A conservative, affirmative classification of a current, multi-action request.
 * Tool names in quotes, examples, educational questions, and denied clauses are
 * not permissions. The normal single-action paths remain unchanged. */
export type CompoundTool =
  | "web_search" | "find_web_image" | "deep_research" | "debian_browser"
  | "create_artifact" | "create_microtool" | "analyze_data" | "convert_units" | "debian_files" | "debian_terminal" | "share_workspace_file"
  | "share_workspace_zip" | "spawn_subagent" | "skill" | "manage_memory" | "send_push_notification";
const labels: Record<CompoundTool,[string,string]> = {
  create_artifact:["Создание файла","Create file"],
  convert_units:["Перевод единиц","Unit conversion"],
  web_search:["Веб-поиск","Web search"],find_web_image:["Поиск изображений","Image search"],
  deep_research:["Deep Research (сбор источников)","Deep Research (evidence gathering)"],
  debian_browser:["Браузер Chromium","Chromium browser"],create_microtool:["Микроинструмент","Microtool"],
  analyze_data:["Статистический расчёт","Statistical calculations"],debian_files:["Рабочие файлы","Workspace files"],debian_terminal:["Терминал","Terminal"],
  share_workspace_file:["Выгрузка файлов","File delivery"],share_workspace_zip:["Выгрузка ZIP","ZIP delivery"],
  spawn_subagent:["Субагенты","Subagents"],skill:["Навык (загрузка инструкций)","Skill (guidance loaded)"],
  manage_memory:["Память","Memory"],send_push_notification:["Push (передача приложению)","Push (handed to app)"],
};
const informational = /^(?:['"«“\x60]|как\s|что\s|почему\s|можно ли\s|объясни|пример|how\s|what\s|can i\s|which\s|explain\b|перечисли\s|list\s|напиши промпт|write a prompt)/iu;
export function requestsBrowserDownload(input: string) {
  const text = input.trim();
  return !informational.test(text) &&
    !/(?:не\s+(?:надо\s+|нужно\s+)?скач|без\s+скач|(?:never|do not|don['’]t|without)\s+download)/iu.test(text) &&
    /(?:^|[\s,;])(?:скачай(?:те)?|загрузи(?:те)?\s+по\s+ссылке|\bdownload\b)/iu.test(text) &&
    /https?:\/\/|www\.|браузер|ссылк|с\s+сайта|chromium|\bbrowser\b|\blink\b|\bfrom\s+(?:the\s+)?(?:site|page)\b/iu.test(text);
}
export function compoundToolIntent(input:string):ReadonlySet<CompoundTool>|null {
  const text=input.trim();
  if(text.length>24_000||informational.test(text))return null;
  const download = requestsBrowserDownload(text);
  // Don't split normal noun lists (e.g. "CSV и папку"). Two explicit verbs
  // are sufficient even for a short request.
  const clauses=text.split(/;|\n|[.!?]\s+|\s+(?:затем|потом|далее|also|then|next)\s+|(?:,\s*|\s+(?:и|and)\s+)(?=скачай|прочитай|открой|найди|проверь|запусти|выполни|посчитай|создай|сохрани|запиши|прикрепи|переведи|упакуй|заархивируй|сконвертируй|отправь|\b(?:download|open|read|run|execute|check|save|write|attach|convert|zip|count)\b)/iu).map(s=>s.trim());
  const set=new Set<CompoundTool>();
  let actionable=0;
  for(const clause of clauses){
    if(!clause||/^[«“"`]|(?:^|\s)(?:не|never|don't|do not|without|без)\s+(?:скач|выполня|запусти|терминал|download|execute|terminal|использу|запуска|отправ|сохраня|созда|открыва|ищи|use|run|send|save|create|open|search)/iu.test(clause))continue;
    if(!/(?:скачай|загрузи|запиши|прочитай|выполни|переведи|упакуй|\b(?:download|read|execute|count)\b|проведи|найди|поищи|подбери|запусти|открой|проверь|рассчитай|посчитай|сравни|создай|сохрани|сконвертируй|сожми|заархивируй|делегируй|примени|используй|задействуй|отправь|прикреп|подготовь|собери|\b(?:research|conduct|find|search|open|check|verify|calculate|compare|create|write|save|convert|compress|archive|zip|delegate|run|launch|apply|use|send|attach|prepare)\b)/iu.test(clause))continue;
    actionable++;
    if(/веб[- ]?поиск|поиск\s+в\s+интернет|поиск\s+в\s+сети|найди\s+в\s+интернет|\b(?:web search|search the web|search online)\b/iu.test(clause))set.add("web_search");
    if(/поиск\s+изображен|поиск\s+фото|найди\s+[^;]{0,40}(?:диаграмм|изображен|фото)|\b(?:image search|photo search|find (?:images|photos|charts))\b/iu.test(clause))set.add("find_web_image");
    if(/deep research|глубок[а-яё]*\s+исследован/iu.test(clause))set.add("deep_research");
    if(/браузер|chromium|\bbrowser\b/iu.test(clause) || (download && /скачай|загрузи|\bdownload\b/iu.test(clause)))set.add("debian_browser");
    if(/(?:переведи|convert)\s+[\d,.]+\s*(?:км|мм|см|кг|м\/с|km|cm|mm|m\/s|kg|mph|°[cf])/iu.test(clause))set.add("convert_units");
    if (download && /прочитай|покажи\s+содержим|\bread\b/iu.test(clause))set.add("debian_files");
    if(/микроинструмент|микро-инструмент|\bmicro[ -]?tools?\b/iu.test(clause))set.add("create_microtool");
    if(/(?:рассчитай|посчитай|сравни|проанализируй|статистическ|корреляци|calculate|compare|statistical|correlation).{0,80}(?:процент|темп|таблиц|данн|средн|корреляци|growth|rate|table|data|mean|correlation)/iu.test(clause))set.add("analyze_data");
    if(/(?:создай|запиши|сохрани|подготовь|прикреп|\b(?:create|write|save|attach)\b).{0,120}(?:файл|папк|\b(?:csv|md|txt|tsv|jsonl?|yaml|yml|log)\b|\bfiles?\b|\bfolder\b)/iu.test(clause)){
      set.add("debian_files");set.add("share_workspace_file");
    }
    if(/терминал|дебиан|(?:выполни|запусти).{0,30}(?:команд|скрипт|python|wc\b|bash)|\b(?:debian|terminal|shell|(?:run|execute)\s+(?:a |the )?(?:command|script|wc|python|bash))\b/iu.test(clause) ||
      (download && /посчитай|подсчитай|сконвертируй|заархивируй|распакуй|обработай|\b(?:count|convert|zip|unzip|process)\b/iu.test(clause)))set.add("debian_terminal");
    if(/заархивируй|(?:сделай|создай|собери|прикреп|упакуй).{0,24}архив|\b(?:make|create|attach|build|pack)\b.{0,24}\bzip\b|\barchive (?:the|a|these)\b/iu.test(clause)){set.add("debian_files");set.add("share_workspace_zip");}
    if(/суб[ -]?агент|под[ -]?агент|\bsub[ -]?agents?\b/iu.test(clause))set.add("spawn_subagent");
    if(/(?:примени|используй|подключи).{0,30}навык|\b(?:apply|use)\b.{0,30}\bskill\b/iu.test(clause))set.add("skill");
    if(/(?:сохрани|запомни|добавь).{0,75}памят|\b(?:save|store|remember)\b.{0,75}\bmemory\b/iu.test(clause))set.add("manage_memory");
    if(/push[- ]?уведомлен|пуш[- ]?уведомлен|\bpush notification\b/iu.test(clause))set.add("send_push_notification");
  }
  const families=[...set].filter(n=>n!=="share_workspace_file"&&n!=="share_workspace_zip");
  // Keep the existing high-confidence threshold for account operations.
  // Local data handoffs can also use a two-step workflow.
  const dataPair = families.length >= 2 && families.every(n => !["manage_memory","send_push_notification","skill"].includes(n));
  return (actionable>=2 || download) && (families.length>=3 || dataPair) ? set : null;
}
type Evidence = { title:string;url:string };
const trimText=(value:unknown,max:number)=>typeof value==="string"?value.replace(/[\p{Cc}\p{Cf}]/gu," ").trim().slice(0,max):"";
export class CompoundReceipts {
  readonly counts=new Map<string,{ok:number;failed:number}>();
  private readonly sources=new Map<string,Evidence>();
  private readonly exports:string[]=[];
  private readonly calculations:string[]=[];
  constructor(readonly requested:ReadonlySet<CompoundTool>) {}
  record(name:string,ok:boolean,receipt?:unknown){
    const prior=this.counts.get(name)??{ok:0,failed:0};this.counts.set(name,{ok:prior.ok+Number(ok),failed:prior.failed+Number(!ok)});
    if(!receipt||typeof receipt!=="object")return;
    const r=receipt as Record<string,unknown>;
    // Even a partially unsuccessful research stage can contain real sources.
    if(name==="web_search"||name==="deep_research"){
      const hits=name==="web_search"?r.results:r.sources;
      if(Array.isArray(hits))for(const hit of hits.slice(0,12)){
        if(this.sources.size>=12||!hit||typeof hit.url!=="string"||hit.url.length>2048)continue;
        try{
          const url=new URL(hit.url);if(!["http:","https:"].includes(url.protocol)||url.username||url.password)continue;
          this.sources.set(url.href,{url:url.href,title:trimText(hit.title,140)||url.hostname});
        }catch{}
      }
    }
    if(ok&&name==="analyze_data"&&this.calculations.length<2){
      const data={rows:r.rows,mean_growth:r.mean_growth,aggregate_growth:r.aggregate_growth,pearson:r.pearson};
      this.calculations.push(JSON.stringify(data).slice(0,2500));
    }
    if(ok&&(name==="share_workspace_file"||name==="share_workspace_zip")&&this.exports.length<5){
      const filename=trimText(r.filename,160);
      if(filename)this.exports.push(filename);
    }
  }
  uncalled(exclude:readonly string[]=[]){return [...this.requested].filter(n=>!this.counts.has(n)&&!exclude.includes(n));}
  partialEvidence(ru:boolean){
    const blocks:string[]=[];
    if(this.sources.size)blocks.push((ru?"**Найденные источники**":"**Retrieved sources**")+"\n"+[...this.sources.values()].map(({title,url})=>"- "+title.replace(/[\[\]<>]/g,"")+" — "+url).join("\n"));
    if(this.exports.length)blocks.push((ru?"**Прикреплённые файлы**":"**Attached files**")+"\n"+this.exports.map(n=>"- "+n).join("\n"));
    if(this.calculations.length)blocks.push((ru?"**Расчёты по переданным числам (исходные данные требуют проверки)**":"**Calculations on supplied numbers (input provenance unverified)**")+"\n"+this.calculations.map(s=>"\`\`\`json\n"+s+"\n\`\`\`").join("\n"));
    return blocks.join("\n\n");
  }
  summary(ru:boolean){
    const row=(n:string)=>{const label=labels[n as CompoundTool]?.[ru?0:1]??n, value=this.counts.get(n);
      return "- "+label+": "+(!value?(ru?"не выполнено / нет подтверждения":"not performed / unconfirmed"):
        (ru?`подтверждено ${value.ok}, ошибок ${value.failed}`:`${value.ok} confirmed, ${value.failed} failed`));};
    const names=[...new Set([...this.requested,...this.counts.keys()])];
    return (ru?"**Фактические действия**":"**Verified action receipts**")+"\n"+names.map(row).join("\n")+
      (this.exports.length?"\n"+(ru?"Прикреплены: ":"Attached: ")+this.exports.join(", "):"")+
      (this.requested.has("send_push_notification")?(ru?"\nДоставка push на устройство не проверена.":"\nOS push delivery is unverified."):"");
  }
  complete(exclude:readonly string[]=[]){return [...this.requested].filter(name=>!exclude.includes(name)).every(name=>{const c=this.counts.get(name);return !!c?.ok&&!c.failed;});}
  guidance(){return "Continue each explicitly requested independent stage. Confirmed successes may be reused; do not redo them or pretend skipped stages happened. A failed stage must not erase completed work. If necessary, deliver partial results and explicitly name remaining gaps. Only use tools listed for this round. Before concluding, request the as-yet-unattempted stages if possible. Current authoritative status: "+JSON.stringify({results:Object.fromEntries(this.counts),unattempted:this.uncalled()})+".";}
}
