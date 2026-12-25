import { DECISION_LIMITS, locateDecisionCards, validDecisionSource, type DecisionCard } from "./decision-inbox";
import { FORMULA_LIMITS, validateLiveFormula, validFormulaSource, type LiveFormula } from "./live-formula";
import { isRevisionText } from "./revision-check";

export const assistantActionKinds = ["living-conclusion", "decision-inbox", "live-formula", "run-task", "brief", "sources"] as const;
export type AssistantActionKind = typeof assistantActionKinds[number];
export const ACTION_TOOL_NAME = "prepare_assistant_action";
export const ACTION_TURN_LIMIT = 4_800;
const GOAL_LIMIT = 2_000; // Same bound as Workspace Task's TASK_GOAL_LIMIT.
const FRAME_LIMIT = 18_000;
type ActionFields = {action:"living-conclusion"|"brief"|"sources"}
  | {action:"run-task";source?:string}
  | {action:"decision-inbox";source?:string;cards?:DecisionCard[]}
  | {action:"live-formula";source?:string;formula?:LiveFormula};
export type AssistantConversationAction = {id:string} & ActionFields;
const exact=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const only=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).every(key=>keys.includes(key));
const has=(value:Record<string,unknown>,key:string)=>Object.hasOwn(value,key);
const validText=(value:unknown,max:number):value is string=>isRevisionText(value,max)&&!/[\p{Surrogate}]/u.test(value);

/** A narrow positive opt-in gate. Quoted/pasted material after the first colon or
 * line break is data, not another command. The model still must actually call
 * the scoped tool; this recognizer never manufactures an action or a result. */
export function assistantActionIntent(text:string):AssistantActionKind|null{
  if(!validText(text,ACTION_TURN_LIMIT))return null;
  const raw=text.trim(),head=raw.split(/[:\r\n]/u,1)[0];
  const command=head.toLowerCase().replace(/\s+/gu," ");
  if(!command||command.length>300||/^["'«“`]|\b(?:do not|don['’]t|without|instead of|never)\b|(?:^|\s)(?:не|без|вместо|никогда)(?=\s)/iu.test(command))return null;
  const q=command.replace(/^(?:(?:please[, ]+|(?:can|could|would) you\s+|i (?:want|need) (?:you )?to\s+|пожалуйста[, ]+|(?:можешь|можете)\s+|(?:я )?хочу(?:,? чтобы ты)?\s+|давай\s+))+/iu,"");
  // Require a direct instruction, not a feature name in a question or mention.
  if(!/^(?:(?:make|create|build|prepare|open|start|run|launch|use|add|select|attach|answer|save|edit|update|review|analyse|analyze|extract|compare|check|recheck|turn|set up|give me|help me)\b|(?:сделай|создай|собери|составь|подготовь|открой|запусти|начни|используй|выбери|прикрепи|добавь|ответь|сохрани|обнови|проверь|сверь|разбери|проанализируй|выдели|сравни|помоги|преврати)(?=\s|$))/iu.test(q))return null;
  // A second separately recognizable tool in the same instruction requires
  // the ordinary conversation/clarification path, not selecting only one.
  const laterClauses=q.split(/\s+(?:and|then|also|и|затем|потом|также)\s+/iu).slice(1);
  if(laterClauses.some(clause=>assistantActionIntent(clause)!==null))return null;
  const candidates: [AssistantActionKind,RegExp][]=[
    ["living-conclusion",/\bliving conclusion\b|жив(?:ой|ого|ому|ым) вывод|\bcompare\b.{0,50}\b(?:csv|tsv|two tables)\b|сравни.{0,65}(?:csv|tsv|две таблиц)|проверь.{0,80}(?:изменил(?:ся|ись)|изменен).{0,30}вывод|(?:сверь|проверь).{0,24}вывод.{0,24}(?:csv|tsv)|\brecheck\b.{0,42}\bconclusion\b.{0,42}\b(?:csv|tsv)\b/iu],
    ["decision-inbox",/\bdecision inbox\b|разбор(?:а)? намерени|разбери.{0,45}намерени|\b(?:review|analy[sz]e|extract)\b.{0,65}\b(?:intentions?|requests? and constraints?|requests?, constraints?)\b|(?:выдели|разбери).{0,65}(?:просьб.{0,24}ограничени|требован.{0,24}вопрос)/iu],
    ["live-formula",/\blive formula\b|\b(?:interactive|editable|adjustable) calculator\b|жив(?:ая|ую|ой) формул|(?:интерактивн|редактируем|настраиваем)\p{L}* калькулятор|^(?:создай|сделай|собери)(?: мне)? калькулятор(?: для [^?]+)?[.!]?$|^(?:create|make|build)(?: me)?(?: an?)? calculator(?: for [^?]+)?[.!]?$/iu],
    ["run-task",/\b(?:run task|workspace task|multi[ -]step task|start a task|run a task|launch a task)\b|(?:пошагов|многошагов)\p{L}* задач|(?:задач[ауи]|запуск задач)\s+(?:в рабочем пространстве|по файлам|с источниками)|^(?:запусти|открой)(?: мне)? задач[ау][.!]?$|\brun a file task\b|\b(?:run|start|prepare)\b.{0,45}\b(?:analysis|report)\b.{0,45}\b(?:selected|local) files\b/iu],
    ["brief",/\b(?:conversation|reusable|chat) brief\b|\b(?:save|edit|prepare|update|use)\b.{0,45}\b(?:conversation context|chat context)\b|\b(?:use|add) (?:my|the) saved brief\b|добавь(?: мой)? сохран[её]нный бриф(?=$|\s|[.!?])|^открой бриф[.!]?$|(?:бриф|памятк\p{L}*).{0,30}(?:диалог|разговор)|(?:бриф|контекст)(?:\s+для)?\s+(?:этого\s+)?(?:диалога|разговора)|(?:сохрани|обнови|подготовь).{0,40}контекст.{0,24}(?:диалог|разговор)/iu],
    ["sources",/\b(?:select|attach|use|choose)\b.{0,45}\b(?:my|local|selected|attached) (?:sources|documents|files)\b|\banswer\b.{0,40}\b(?:from|using|based on)\b.{0,40}\b(?:my|local|selected|attached) (?:sources|documents|files)\b|^(?:выбери|прикрепи|добавь) источник\p{L}*[.!]?$|^(?:select|attach|choose) sources[.!]?$|(?:выбери|прикрепи|используй|добавь).{0,32}(?:мо[иихй]|локальн\p{L}*|выбранн\p{L}*)\s+(?:источник\p{L}*|документ\p{L}*|файл\p{L}*)|ответь.{0,40}\sпо\s+(?:моим|выбранным|прикрепленным|прикреплённым|локальным)\s+(?:источник\p{L}*|документ\p{L}*|файл\p{L}*)/iu],
  ];
  const namedFormula=/\blive formula\b|\b(?:interactive|editable|adjustable) calculator\b|жив(?:ая|ую|ой) формул|(?:интерактивн|редактируем|настраиваем)\p{L}* калькулятор/iu.test(q);
  // In bare calculator shorthand, a leading implementation request after
  // the delimiter is ordinary code. Do not scan the supplied data for language
  // names when a user explicitly requests the named interactive tool.
  const sourceLead=raw.slice(head.length).replace(/^[:\r\n]\s*/u,"");
  const codeLead=/^(?:(?:in|using|with|на|с помощью)\s+(?:python|javascript|typescript|js|ts|java|kotlin|rust|c\+\+|c#|html|react|питон\p{L}*|джава\p{L}*)(?=$|[\s,.!?;:])|(?:write|generate|show|give)(?: the| me)? code\b|(?:напиши|сгенерируй|покажи|дай)\s+код(?=$|[\s,.!?;:])|кодом(?=$|[\s,.!?;:])|код\s+на\s+)/iu.test(sourceLead);
  const hits=candidates.filter(([kind,re])=>re.test(q)&&!(kind==="live-formula"&&((!namedFormula&&codeLead)||/\b(?:python|javascript|typescript|html|code|programming|react|app)\b|(?:код(?:ом|а)?|программ|приложени|на\s+(?:питон|джава|си\b))/iu.test(q))));
  return hits.length===1?hits[0][0]:null;
}

/** Only exact latest-user evidence. No model-invented source, old conversation,
 * connector data, or model-supplied filename/owner/persistence destination. */
function exactSource(value:unknown,latest:string,limit:number):value is string{
  return validText(value,limit)&&value.trim()===value&&latest.includes(value)&&latest.indexOf(value)===latest.lastIndexOf(value);
}
export function validateAssistantActionArgs(value:unknown,expected:AssistantActionKind,latest:string):ActionFields|null{
  if(!exact(value)||value.action!==expected||assistantActionIntent(latest)!==expected)return null;
  if(expected==="living-conclusion"||expected==="brief"||expected==="sources")return only(value,["action"])?{action:expected}:null;
  const limit=expected==="run-task"?GOAL_LIMIT:expected==="decision-inbox"?DECISION_LIMITS.source:FORMULA_LIMITS.source;
  const canSource=has(value,"source");
  if(canSource&&!exactSource(value.source,latest,limit))return null;
  const source=canSource?value.source as string:undefined;
  if(expected==="run-task")return only(value,["action","source"])?{action:expected,...(source!==undefined?{source}:{})}:null;
  if(expected==="decision-inbox"){
    if(!only(value,["action","source","cards"]))return null;
    if(!has(value,"cards"))return {action:expected,...(source!==undefined?{source}:{})};
    if(!source||!validDecisionSource(source))return null;
    const cards=locateDecisionCards(source,{cards:value.cards});
    return cards===null?null:{action:expected,source,cards:cards.map(({kind,quote,interpretation})=>({kind,quote,interpretation}))};
  }
  if(!only(value,["action","source","formula"]))return null;
  if(!has(value,"formula"))return {action:expected,...(source!==undefined?{source}:{})};
  if(!source||!validFormulaSource(source))return null;
  const formula=validateLiveFormula(source,value.formula);
  return formula?{action:expected,source,formula}:null;
}

/** Re-validate the entire received frame, not arbitrary model prose/artifacts. */
export function readAssistantActionFrame(data:string,latestUserText:string):AssistantConversationAction|null{
  if(typeof data!=="string"||data.length>FRAME_LIMIT)return null;
  try{
    const parsed:unknown=JSON.parse(data),expected=assistantActionIntent(latestUserText);
    if(!expected||!exact(parsed)||typeof parsed.id!=="string"||!/^action_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(parsed.id))return null;
    const {id,...rest}=parsed;
    const action=validateAssistantActionArgs(rest,expected,latestUserText);
    return action?{id,...action}:null;
  }catch{return null;}
}
