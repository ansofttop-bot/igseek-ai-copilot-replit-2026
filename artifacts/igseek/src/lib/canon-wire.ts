import {CANON_LIMIT as L, type CanonSuggestionInput} from './canon';
const keys=(v:unknown,expected:string[]): v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===expected.slice().sort().join(',');
const txt=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max&&!!x.trim()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
export function toCanonWire(q:CanonSuggestionInput):CanonSuggestionInput {
  // Remap private source/project ids: only these ephemeral handles leave the device.
  return {oldFact:q.oldFact,newFact:q.newFact,fragments:q.fragments.map((f,i)=>({id:'f'+i,kind:f.kind,text:f.text,basis:f.basis}))};
}
export function parseCanonWire(x:unknown):CanonSuggestionInput|null{
  if(!keys(x,['oldFact','newFact','fragments'])||!txt(x.oldFact,L.fact)||!txt(x.newFact,L.fact)||!Array.isArray(x.fragments)||!x.fragments.length||x.fragments.length>L.links)return null;
  let length=x.oldFact.length+x.newFact.length;
  for(const [i,f] of x.fragments.entries()){
    if(!keys(f,['id','kind','text','basis'])||f.id!==('f'+i)||typeof f.kind!=='string'||!['dialogue','story','mechanic'].includes(f.kind)||!txt(f.text,L.text)||!txt(f.basis,L.fact))return null;
    length+=f.text.length+f.basis.length;
  }
  return length<=16_000?x as CanonSuggestionInput:null;
}
export function parseCanonOutput(x:unknown,q:CanonSuggestionInput):{id:string;text:string}[]|null {
  if(!keys(x,['changes'])||!Array.isArray(x.changes)||x.changes.length>q.fragments.length)return null;
  const seen=new Set<string>(),out:{id:string;text:string}[]=[];
  for(const c of x.changes){
    if(!keys(c,['id','text'])||typeof c.id!=='string'||seen.has(c.id)||!q.fragments.some(f=>f.id===c.id)||!txt(c.text,L.text))return null;
    seen.add(c.id);out.push({id:c.id,text:c.text});
  }return out;
}
