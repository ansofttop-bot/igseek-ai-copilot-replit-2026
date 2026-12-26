/** Server-only, deterministic first-pass review aid. Accept ONLY reviewed Space snapshots the
 * acting user acquired. No network, external model, private thread, persistence or verdict.
 * A score measures similarity of local features, NOT probability of infringement. */
import { inflateSync } from "node:zlib";
import type { SpaceSnapshot } from "./space-contract";

export type SimilarityInput = { title: string; description?: string; snapshot: SpaceSnapshot };
export type SimilarityCandidate = SimilarityInput & { id: string };
export type SpaceSimilarityReason = "exact_content" | "similar_text" | "similar_features" | "similar_image" | "similar_title";
export type SpaceSimilarityMatch = { id: string; score: number; reasons: SpaceSimilarityReason[] };
export const SPACE_SIMILARITY_CANDIDATES = 16;
const TEXT_LIMIT = 48_000, TOKEN_LIMIT = 2600, URL_LIMIT = 1_398_140;

const stop = new Set(("the this that then with was were are from for into and has have had not your you our its their can will how what app chat project assistant help hello please thanks example create open save start new submit cancel close yes no " +
  "это для как так что вот при или если без они она оно был была были есть чтобы меня мне свой свои вам где когда тоже потом через над под всё все этой этого этот привет спасибо пожалуйста помоги пример проект приложение чат ассистент создать открыть сохранить новый начать кнопку кнопка").split(/\s+/));
const genericIdentifiers = new Set(("app main root btn button submit form event value data state render init update handleClick onClick element container input output result getData setData counter count total user index message buttonClick").toLowerCase().split(" "));
// A small bilingual concept vocabulary complements lexical matches. No claims of
// semantic certainty: a title, description or broad topic on its own is never evidence.
const concepts = new Map<string,string>();
function stem(w:string):string {
  if (/^[а-я]+$/u.test(w) && w.length >= 6) {
    const s = w.replace(/(?:иями|ами|ями|ыми|ими|ого|его|ому|ему|ах|ях|ов|ев|ая|яя|ой|ый|ий|ое|ее|ые|ие|ам|ям|ом|ем|ы|и|а|я|у|ю|е|о)$/u,"");
    return s.length >= 4 ? s : w;
  }
  if (/^[a-z]{6,}$/u.test(w)) return w.replace(/ies$/u,"y").replace(/(?:ing|ed|s)$/u,"");
  return w;
}
for (const group of [
  ["маяк","lighthouse","beacon"],["шторм","буря","бурю","storm","tempest"],["карта","карты","карту","map"],
  ["остров","island"],["архив","archive"],["письмо","письма","letter"],["капитан","captain","шкипер"],
  ["мастерская","workshop"],["поезд","train"],["пещера","cave","грот"],["путешествие","journey","путешествия"],
  ["туман","тумана","fog","mist"],["путник","traveler","traveller"],["бюджет","budget"],
  ["расход","траты","expense"],["доход","выручка","income"],["поиск","search"],["календарь","calendar"],
  ["маршрут","route"],["экспорт","export"],["график","chart","диаграмма","graph"],["фильтр","filter"],
]) for (const word of group) concepts.set(stem(word),group[0]);
type Lex = { words: Set<string>; pairs: Set<string>; concepts: Set<string> };
function lex(text:string):Lex {
  const words=new Set<string>(),pairs=new Set<string>(),meaning=new Set<string>(); let prev="",n=0;
  const normalized=text.slice(0,TEXT_LIMIT).normalize("NFKC").toLowerCase().replace(/ё/g,"е");
  // For unspaced CJK runs emit local two-character units instead of treating a paragraph as one token.
  for (const m of normalized.matchAll(/[\p{L}\p{N}]+/gu)) {
    if(n>=TOKEN_LIMIT) break;
    const raw=m[0], units=(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2,}$/u.test(raw))
      ? Array.from(raw.slice(0,512)).map((c,i,a)=>i ? a[i-1]+c : "").filter(Boolean) : [raw];
    for(const word of units){
      if(n>=TOKEN_LIMIT) break;
      if(word.length<2 || word.length>64 || stop.has(word) || /^\d+$/u.test(word)) continue;
      const s=stem(word); words.add(s); meaning.add(concepts.get(s)??s); if(prev)pairs.add(prev+" "+s); prev=s; n++;
    }
  }
  return {words,pairs,concepts:meaning};
}
function overlap(a: Set<string>, b: Set<string>) {
  const small=a.size<=b.size?a:b,large=small===a?b:a; let hit=0;
  for(const s of small)if(large.has(s))hit++;
  // Sørensen–Dice, deliberately symmetric: a short quotation inside a long work is not a copy signal.
  return {hit, dice:hit ? 2*hit/(a.size+b.size):0};
}
function bodyTextScore(a:Lex,b:Lex):number {
  const w=overlap(a.words,b.words),p=overlap(a.pairs,b.pairs),c=overlap(a.concepts,b.concepts);
  // Matching a bag of words without the same order needs stronger support; topic alone is insufficient.
  if(w.hit>=6 && w.dice>=0.58 && p.hit>=3 && p.dice>=0.27) return Math.min(.98,.58+.25*w.dice+.17*p.dice);
  if(w.hit>=8 && w.dice>=.83 && p.hit>=2) return Math.min(.93,.72+.2*w.dice);
  if(c.hit>=9 && c.dice>=.82 && w.hit>=4 && p.hit>=1) return Math.min(.89,.68+.2*c.dice);
  return 0;
}
function sample(s:string):string {
  if(s.length<=TEXT_LIMIT)return s;
  const size=TEXT_LIMIT/3,mid=(s.length-size)>>1;
  return s.slice(0,size)+"\n"+s.slice(mid,mid+size)+"\n"+s.slice(-size);
}
function appParts(html:string): { visible:string; ids:Set<string> } {
  const ids=new Set<string>(),visible:string[]=[]; let inHead=false,p=0;
  const src=sample(html),folded=src.replace(/[A-Z]/g,c=>c.toLowerCase()); // never evaluate HTML or execute JS
  const add=(id:string)=>{id=id.toLowerCase(); if(id.length>=5 && !genericIdentifiers.has(id) && ids.size<384)ids.add(id);};
  while(p<src.length){
    const tag=src.indexOf("<",p),end=tag<0?src.length:tag, segment=src.slice(p,end);
    if(!inHead)visible.push(segment);
    if(tag<0)break;
    const right=src.indexOf(">",tag+1); if(right<0)break;
    const markup=src.slice(tag+1,Math.min(right,tag+513)),t=markup.match(/^\s*(\/?)([a-z][\w-]*)\b/i);
    if(t){const name=t[2].toLowerCase();
      if(name==="head")inHead=!t[1];
      else if(!t[1]&&(name==="script"||name==="style")){
        const close=folded.indexOf("</"+name,right+1),until=close<0?src.length:close;
        // A '<' comparison in JS is not an HTML tag. Also inspect head-hosted scripts.
        if(name==="script")for(const m of src.slice(right+1,until).matchAll(/\b(?:function|const|let|class|var)\s+([A-Za-z_$][\w$]{3,63})/g))add(m[1]);
        if(close<0)break;
        const endTag=src.indexOf(">",close+name.length+2); if(endTag<0)break;
        p=endTag+1;continue;
      } else if(!inHead && !t[1]) for(const m of markup.matchAll(/\b(id|data-feature|aria-label|alt|placeholder)\s*=\s*["']([^"']{2,90})["']/gi)){
      if(m[1]==="id"||m[1]==="data-feature") add(m[2]); else visible.push(m[2]);
    }}
    p=right+1;
  }
  return {visible:visible.join(" "),ids};
}

type RasterFeature = { grid: Float32Array; ratio:number };
type PixelBudget = { left:number };
/** Cheap color/layout comparison of standard 8-bit non-interlaced PNGs accepted by Space.
 * Other validated raster encodings support exact comparison only. Bounded input, inflation,
 * decoded pixels per request and scanlines. Never fetch, render or invoke an image delegate. */
function pngFeature(url:string,budget:PixelBudget):RasterFeature|null{
  const header="data:image/png;base64,";
  if(!url.startsWith(header)||url.length>URL_LIMIT||url.length<64||budget.left<256)return null;
  try{
    const b=Buffer.from(url.slice(header.length),"base64");
    if(b.length<45||b.readUInt32BE(0)!==0x89504e47||b.readUInt32BE(4)!==0x0d0a1a0a||b.readUInt32BE(8)!==13||b.toString("ascii",12,16)!=="IHDR")return null;
    const w=b.readUInt32BE(16),h=b.readUInt32BE(20),type=b[25],ch=({0:1,2:3,4:2,6:4} as Record<number,number>)[type];
    if(!ch||b[24]!==8||b[26]||b[27]||b[28]||w<16||h<16||w>2048||h>2048||w*h>1_048_576||w*h>budget.left)return null;
    const chunks:Buffer[]=[]; let ended=false;
    for(let i=8,n=0;i+12<=b.length && n++<512;){
      const size=b.readUInt32BE(i),end=i+size+12; if(end>b.length)return null;
      const tag=b.toString("ascii",i+4,i+8);
      if(tag==="IDAT")chunks.push(b.subarray(i+8,i+8+size));
      if(tag==="tRNS"||tag==="acTL"||tag==="fcTL")return null;
      if(tag==="IEND"){ended=end===b.length && !size;break;} i=end;
    }
    if(!ended||!chunks.length)return null;
    budget.left-=w*h;
    const stride=w*ch,raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:(stride+1)*h});
    if(raw.length!==(stride+1)*h)return null;
    const grid=new Float32Array(192),weights=new Uint32Array(64),step=Math.max(1,Math.floor(Math.min(w,h)/64));
    let row=new Uint8Array(stride),prev=new Uint8Array(stride);
    for(let y=0;y<h;y++){
      const base=y*(stride+1),filter=raw[base]; if(filter>4)return null;
      if(filter===0)row.set(raw.subarray(base+1,base+1+stride));
      else for(let j=0;j<stride;j++){
        const a=j>=ch?row[j-ch]:0,bb=prev[j],c=j>=ch?prev[j-ch]:0;
        let f=a;
        if(filter===2)f=bb;
        else if(filter===3)f=(a+bb)>>1;
        else if(filter===4){const p=a+bb-c,pa=Math.abs(p-a),pb=Math.abs(p-bb),pc=Math.abs(p-c);f=pa<=pb&&pa<=pc?a:pb<=pc?bb:c;}
        row[j]=raw[base+1+j]+f;
      }
      if(y%step===0)for(let x=0;x<w;x+=step){
        const i=x*ch,cell=Math.floor(y*8/h)*8+Math.floor(x*8/w),alpha=ch===2||ch===4?row[i+ch-1]/255:1;
        weights[cell]++;
        for(let k=0;k<3;k++)grid[cell*3+k]+=row[i+(ch<3?0:k)]*alpha+127*(1-alpha);
      }
      [prev,row]=[row,prev];
    }
    let edges=0; for(let i=0;i<64;i++)for(let k=0;k<3;k++){
      const idx=i*3+k;grid[idx]/=weights[i]||1;
      if(i%8)edges+=Math.abs(grid[idx]-grid[idx-3]);
      if(i>=8)edges+=Math.abs(grid[idx]-grid[idx-24]);
    }
    return edges/336>=10?{grid,ratio:w/h}:null; // bland solid/gradient thumbnails are too ambiguous
  }catch{return null;}
}
function visualScore(a:RasterFeature|null,b:RasterFeature|null):number{
  if(!a||!b||Math.abs(Math.log(a.ratio/b.ratio))>.10)return 0;
  let error=0; for(let i=0;i<a.grid.length;i++)error+=Math.abs(a.grid[i]-b.grid[i]);
  const mae=error/a.grid.length;return mae<=9?Math.min(.97,.97-mae/150):0;
}
type Prepared={body:Lex; ids:Set<string>; title:Lex; description:Lex};
function prepare(v:SimilarityInput):Prepared{
  const s=v.snapshot;
  let text="",ids=new Set<string>();
  if(s.kind==="chat")text=sample(s.messages.slice(0,40).map(m=>m.content.slice(0,8000)).join("\n"));
  if(s.kind==="app"){const a=appParts(s.html);text=a.visible;ids=a.ids;}
  return {body:lex(text),ids,title:lex(v.title.slice(0,120)),description:lex((v.description??"").slice(0,500))};
}
function exact(a:SpaceSnapshot,b:SpaceSnapshot):boolean {
  if(a.kind==="chat"&&b.kind==="chat")return a.messages.length<=40&&a.messages.length===b.messages.length&&
    a.messages.every((m,i)=>m.role===b.messages[i].role && m.content===b.messages[i].content);
  if(a.kind==="app"&&b.kind==="app")return a.html.length<=163840 && a.html===b.html;
  return a.kind==="image"&&b.kind==="image"&&a.dataUrl.length<=URL_LIMIT&&a.dataUrl===b.dataUrl;
}
/** Candidates must already be filtered by authenticated acquirer, kind, and distinct listing
 * ID (most relevant/recent first) at query time; entries beyond the cap are deliberately not scanned.
 * Caller resolves returned IDs into authorized public provenance; no raw match content is returned. */
export async function findSpaceSimilarities(draft:SimilarityInput,acquired:readonly SimilarityCandidate[]):Promise<SpaceSimilarityMatch[]>{
  const out:SpaceSimilarityMatch[]=[],seen=new Set<string>(),d=prepare(draft),budget={left:4*1024*1024};
  let draftRaster:RasterFeature|null|undefined;
  for(const v of acquired.slice(0,SPACE_SIMILARITY_CANDIDATES)){
    if(!v.id||seen.has(v.id)||v.snapshot.kind!==draft.snapshot.kind)continue;
    seen.add(v.id);
    const b=prepare(v),reasons:SpaceSimilarityReason[]=[]; let score=0;
    if(draft.snapshot.kind==="image"&&v.snapshot.kind==="image"){
      if(exact(draft.snapshot,v.snapshot)){score=1;reasons.push("exact_content");}
      else{
        if(draftRaster===undefined)draftRaster=pngFeature(draft.snapshot.dataUrl,budget);
        if(draftRaster)score=visualScore(draftRaster,pngFeature(v.snapshot.dataUrl,budget));
        if(score)reasons.push("similar_image");
      }
    }else{
      const enough=Math.min(d.body.words.size,b.body.words.size)>=6 || Math.min(d.ids.size,b.ids.size)>=5;
      if(enough&&exact(draft.snapshot,v.snapshot)){score=1;reasons.push("exact_content");}
      else{
        score=bodyTextScore(d.body,b.body); if(score)reasons.push("similar_text");
        const f=overlap(d.ids,b.ids);
        if(f.hit>=5&&f.dice>=.72){score=Math.max(score,.66+.29*f.dice);reasons.push("similar_features");}
      }
    }
    if(!score)continue;
    const t=overlap(d.title.words,b.title.words);
    if(t.hit>=2 && t.dice>=.75){reasons.push("similar_title");score=Math.min(1,score+.015);}
    // Description can strengthen an already qualified signal but never create one.
    if(bodyTextScore(d.description,b.description))score=Math.min(1,score+.01);
    out.push({id:v.id,score:Math.round(score*1000)/1000,reasons});
  }
  return out.sort((a,b)=>b.score-a.score||(a.id<b.id?-1:a.id>b.id?1:0)).slice(0,3);
}
