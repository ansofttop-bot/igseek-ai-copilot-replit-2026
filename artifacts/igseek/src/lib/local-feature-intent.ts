import { isTwinRequest } from "./twin-csv";
import type { CanonSource } from "./canon";

export type LocalFeature = "canon" | "twin";
export function localFeatureIntent(text: string): LocalFeature | null {
  const request = text.trim();
  // Commands can precede a task. Always handle explicit Twin locally, even for
  // a long request: never fall through to a model because a privacy prompt was long.
  if (/^\/twin(?=$|[\s:])/i.test(request) || isTwinRequest(request.slice(0,2000))) return "twin";
  // A camera brand, general question about canon, or a code sample is not consent.
  if (/^\/canon(?=$|[\s:])/i.test(request) ||
      /^(?:(?:открой|запусти|включи|используй|open|launch|start|use)\s+(?:(?:режим|инструмент|the)\s+)?(?:igseek\s+)?(?:canon|канон)|igseek\s+canon)(?=$|[\s:,.!])/i.test(request) ||
      /^(?:создай|создать|обнови|измени|проверь|заведи|запомни)\s+канон(?:\s+(?:мира|игры|проекта|истории)|\s*[:.!]|$)/i.test(request)) return "canon";
  return null;
}
type Turn = { id:string; role:"user"|"assistant"; content:string };
export function canonDialogueSources(turns: readonly Turn[], en: boolean): CanonSource[] {
  return turns.slice(-12).flatMap(({id,role,content},i) =>
    typeof id==="string" && typeof content==="string" && content.trim() && content.length<=6000 && !/<!--|data:\w+\/|<\/?[A-Za-z][^>]*>|!\[[^\]]*\]\(/i.test(content)
    ? [{id:"turn:"+id,kind:"dialogue" as const,label:(role==="user"?(en?"You":"Вы"):(en?"Reply":"Ответ"))+" · "+(i+1),text:content}] : []);
}
// Only narrative material; never scan executable code, hidden files or settings.
export function canonEngineSources(files: Readonly<Record<string,string>>): CanonSource[] {
  return Object.entries(files).filter(([path,text])=>typeof text==="string" && text.trim() && text.length<=6000 &&
    !path.split("/").some(part=>!part || part.startsWith(".")) && path.length<=128 &&
    /\.(?:md|txt)$/i.test(path) && /(?:story|lore|narrative|dialog|quest|world|mechanic|rules|канон|сюжет|истори|сцен|диалог|квест|механик|правил)/i.test(path) &&
    !/(?:secret|credential|private|config|token|password|секрет|парол)/i.test(path)
  ).slice(0,12).map(([path,text],i)=>({id:"file:"+i+":"+encodeURIComponent(path).slice(0,120),label:path,kind:
    /(?:dialog|диалог)/i.test(path)?"dialogue":/(?:quest|квест|mechanic|rules|механик|правил)/i.test(path)?"mechanic":"story",text}));
}
