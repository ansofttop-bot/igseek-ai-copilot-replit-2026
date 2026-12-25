// Device-only, opt-in notebook: this module has no network, auth or model dependencies.
export const BRIEF_FIELDS = ["goal", "decisions", "constraints"] as const;
export type Field = typeof BRIEF_FIELDS[number];
export type Brief = Record<Field,string>;
export const BLANK: Brief = {goal:"", decisions:"", constraints:""};
export const FIELD_LIMIT = 500; // same UTF-16 units as textarea.maxLength
export const DRAFT_LIMIT = 16_000;
export const LABELS = {
  en: {goal:"Goal", decisions:"Decisions", constraints:"Constraints"},
  ru: {goal:"Цель", decisions:"Решения", constraints:"Ограничения"},
};
type Store = Pick<Storage,"getItem"|"setItem"|"removeItem">;
export function briefKey(uid: string, thread: string) {
  // Tuples avoid delimiter/guest collisions. Anonymous sessions have no persisted notebook.
  if (!uid || !thread) throw Error("missing scope");
  return "igseek:assistant-brief:v1:"+JSON.stringify([uid,thread]);
}
const valid = (x: unknown): x is Brief => !!x && typeof x === "object" &&
  Object.keys(x).length === BRIEF_FIELDS.length &&
  BRIEF_FIELDS.every(k => Object.hasOwn(x,k) && typeof (x as Brief)[k] === "string" && (x as Brief)[k].length <= FIELD_LIMIT);
export type Snapshot = { ok:true; raw:string|null; value:Brief }
  | {ok:false; reason:"corrupt"; raw:string} | {ok:false; reason:"unavailable"};
export function loadBrief(get:()=>Store,key:string): Snapshot {
  let raw: string|null;
  try { raw=get().getItem(key); } catch { return {ok:false,reason:"unavailable"}; }
  if(raw===null) return {ok:true,raw,value:{...BLANK}};
  if(raw.length <= 10_000) {
    try {
      const row=JSON.parse(raw);
      if(row?.v===1 && valid(row.fields)) return {ok:true,raw,value:row.fields};
    } catch { /* Corrupt content is never interpreted, inserted or overwritten. */ }
  }
  return {ok:false,reason:"corrupt",raw};
}
export function changeBrief(get:()=>Store,key:string,expected:string|null,fields:Brief|null): "ok"|"changed"|"failed" {
  if(fields!==null && (!valid(fields) || !BRIEF_FIELDS.some(k=>fields[k].trim()))) return "failed";
  try {
    const store=get();
    if(store.getItem(key)!==expected) return "changed";
    const raw=fields===null ? null : JSON.stringify({v:1,fields});
    if(raw===null) store.removeItem(key); else store.setItem(key,raw);
    return store.getItem(key)===raw ? "ok" : "failed";
  } catch { return "failed"; }
}
export function previewBrief(fields:Brief,selected:readonly Field[],en:boolean) {
  if(!valid(fields)) return "";
  const parts=BRIEF_FIELDS.filter(k=>selected.includes(k) && fields[k].trim())
    .map(k=>(en?LABELS.en:LABELS.ru)[k]+": "+fields[k].trim());
  return parts.length ? [en?"Conversation brief":"Памятка диалога",...parts].join("\n") : "";
}
export function addBriefToDraft(draft:string,block:string):string|null {
  if(!block || draft.length+block.length+(draft ? 2 : 0)>DRAFT_LIMIT || draft===block || draft.endsWith("\n\n"+block)) return null;
  return draft ? draft+"\n\n"+block : block;
}
