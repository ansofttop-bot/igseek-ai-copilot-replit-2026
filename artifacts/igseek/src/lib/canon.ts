/** Canon stores attributed excerpts as independent text copies, never executable project files. */
export const CANON_LIMIT = { links:12, text:6000, fact:600, label:140 } as const;
export type CanonKind = 'dialogue'|'story'|'mechanic';
export type CanonSource = {id:string; label:string; kind:CanonKind; text:string};
export type CanonLink = CanonSource & {basis:string};
export type CanonWorld = {version:1; revision:number; fact:string; links:CanonLink[]};
export type CanonSuggestionInput = {oldFact:string; newFact:string; fragments:{id:string; kind:CanonKind; text:string; basis:string}[]};
export type CanonProposal = {id:string; before:string; after:string; basis:string; method:'literal'|'review'|'model'|'manual';assessment?:'affected'|'no-change'};
export type CanonPlan = {revision:number; oldFact:string; newFact:string; rows:CanonProposal[]};
const kinds = ['dialogue','story','mechanic'];
const validText=(x:unknown,max:number):x is string=>typeof x==='string' && x.length<=max && !!x.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const validId=(x:unknown):x is string=>typeof x==='string' && x.length>0 && x.length<=180 && !/[\s\x00-\x1f\x7f]/u.test(x);
export function validCanonSource(x:unknown):x is CanonSource {
  if(!x||typeof x!=='object'||Array.isArray(x))return false;
  const v=x as CanonSource;return validId(v.id)&&validText(v.label,CANON_LIMIT.label)&&kinds.includes(v.kind)&&validText(v.text,CANON_LIMIT.text);
}
export function parseCanon(value:unknown):CanonWorld|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const v=value as CanonWorld;
  if(v.version!==1||!Number.isSafeInteger(v.revision)||v.revision<1||v.revision>=Number.MAX_SAFE_INTEGER-1||!validText(v.fact,CANON_LIMIT.fact)||!Array.isArray(v.links)||v.links.length>CANON_LIMIT.links)return null;
  const ids=new Set<string>(); const links:CanonLink[]=[];
  for(const a of v.links){if(!validCanonSource(a)||!validText(a.basis,CANON_LIMIT.fact)||ids.has(a.id))return null; ids.add(a.id);links.push({id:a.id,label:a.label,kind:a.kind,text:a.text,basis:a.basis});}
  return {version:1,revision:v.revision,fact:v.fact,links};
}
export function createCanon(fact:string):CanonWorld {const w=parseCanon({version:1,revision:1,fact:fact.trim(),links:[]});if(!w)throw Error('fact');return w;}
export function bindCanon(w:CanonWorld,src:CanonSource):CanonWorld {const n=validCanonSource(src)&&parseCanon({...w,revision:w.revision+1,links:[...w.links,{...src,basis:w.fact}]}); if(!n)throw Error('source');return n;}
/** Ties output to the precise revision AND original text. Unchecked links retain their old basis, so a later revision can still repair the backlog. */
export function planCanon(w:CanonWorld,newFact:string):CanonPlan {
  newFact=newFact.trim();if(!validText(newFact,CANON_LIMIT.fact)||(w.fact===newFact && !w.links.some(l=>l.basis!==w.fact)))throw Error('new-fact');
  return {revision:w.revision,oldFact:w.fact,newFact,rows:w.links.filter(l=>l.basis!==newFact).map(l=>{
    const literal=l.text.includes(l.basis)?l.text.split(l.basis).join(newFact):'';
    const usable=validText(literal,CANON_LIMIT.text);
    return {id:l.id,before:l.text,basis:l.basis,after:usable?literal:'',method:usable?'literal':'review'};
  })};
}
export function canonSuggestionInput(w:CanonWorld,p:CanonPlan):CanonSuggestionInput {return {oldFact:p.oldFact,newFact:p.newFact,fragments:p.rows.map(r=>({id:r.id,kind:w.links.find(l=>l.id===r.id)!.kind,text:r.before,basis:r.basis}))};}
export function acceptCanonSuggestions(p:CanonPlan,answers:unknown):CanonPlan {
  if(!Array.isArray(answers)||answers.length>p.rows.length)throw Error('proposals');
  const changes=new Map<string,string>();for(const a of answers){if(!a||typeof a!=='object'||!validId(a.id)||!validText(a.text,CANON_LIMIT.text)||!p.rows.some(r=>r.id===a.id)||changes.has(a.id))throw Error('proposals');changes.set(a.id,a.text);}
  return {...p,rows:p.rows.map(r=>{
    const suggestion=changes.get(r.id);
    const affected=suggestion!==undefined&&suggestion!==r.before;
    const assessment=affected?'affected' as const:'no-change' as const;
    if(r.method==='manual')return {...r,assessment};
    return affected?{...r,after:suggestion!,method:'model',assessment}:{...r,after:'',method:'review',assessment};
  })};
}
export function applyCanon(w:CanonWorld,p:CanonPlan,selected:readonly string[]):CanonWorld {
  if(w.revision!==p.revision||w.fact!==p.oldFact||!validText(p.newFact,CANON_LIMIT.fact)||!Array.isArray(selected)||selected.length>CANON_LIMIT.links)throw Error('stale');
  const ids=new Set(selected); if(ids.size!==selected.length||p.rows.length>CANON_LIMIT.links)throw Error('selection');
  const byId=new Map(p.rows.map(r=>[r.id,r])); if(byId.size!==p.rows.length||selected.some(id=>!byId.has(id)))throw Error('selection');
  for(const r of p.rows){const link=w.links.find(l=>l.id===r.id);if(!link||link.text!==r.before||link.basis!==r.basis)throw Error('stale');if(ids.has(r.id)&&!validText(r.after,CANON_LIMIT.text))throw Error('empty');}
  if(w.fact===p.newFact&&!selected.length)throw Error('selection');
  const n=parseCanon({...w,revision:w.revision+1,fact:p.newFact,links:w.links.map(l=>ids.has(l.id)?{...l,text:byId.get(l.id)!.after,basis:p.newFact}:l)});if(!n)throw Error('invalid');return n;
}
export function canonStorageKey(owner:unknown,scope:unknown):string|null {
  if(!validId(owner)||!validId(scope))return null;
  return `igseek:canon:v1:${encodeURIComponent(owner)}|${encodeURIComponent(scope)}`;
}
export function readCanonSnapshot(raw:string|null):CanonWorld|null {if(!raw||raw.length>460000)return null;try{return parseCanon(JSON.parse(raw));}catch{return null;}}
/** Sample data only; never supplied automatically to model/provider. */
export const canonDemoWorld=()=>[
  {id:'demo-lamp',label:'Реплика смотрителя',kind:'dialogue',text:'Смотритель: «Маяк зажигают в полночь. Приходи к двенадцати».'},
  {id:'demo-quest',label:'Условие квеста',kind:'mechanic',text:'Ворота откроются, когда часы пробьют двенадцать и загорится маяк.'},
  {id:'demo-scene',label:'Сцена на берегу',kind:'story',text:'Вечером герой заснул в ожидании полуночи: тогда на горизонте должен был появиться луч.'},
].reduce<CanonWorld>((w,s)=>bindCanon(w,s as CanonSource),createCanon('Маяк зажигают в полночь'));
