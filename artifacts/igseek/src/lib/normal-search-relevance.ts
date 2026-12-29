import type { WebSearchHit } from "./web-search";

// This ranks provider evidence (headline + excerpt), not URLs, query echoes or
// provider names. It is lexical retrieval, not a factual or semantic verifier.
const STOP = new Set((
  "а без в во для до за и из или к ко как какая какие какой кто между мне мы на над не но о об обо от по под при про с со такую у чем чего что это где когда почему " +
  "найди найдите найти поищи посмотри расскажи расскажите подскажи пожалуйста покажи дай узнать информацию информация сведения данные " +
  "a an and are as at be by can do does for from has have how i in into is it me of on or please show tell that the this to what when where which who with would you about find search information " +
  "de del el en la las los un una y et le les du des sur une der die das im und ein eine über"
).split(/\s+/));
const DESCRIPTOR = new Set((
  "город города городе городах city town стране страны страна стране country company компания компании бренде бренд фильм фильме movie " +
  "история истории history обзор overview guide гид latest current recent новости news последние сегодня сейчас свежие актуальные официальная официальный official"
).split(/\s+/));
const TRANSLIT:Record<string,string> = {
  а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",
  н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",
  щ:"shch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya"
};
const norm = (word:string) => word.normalize("NFKC").toLowerCase().replace(/ё/g,"е")
  .replace(/\p{Script=Latin}/gu, c=>c.normalize("NFD").replace(/\p{M}/gu,""));
const asian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
let segmenter:Intl.Segmenter|undefined;
function words(text:string): string[] {
  return (text.normalize("NFKC").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:\+\+|#)?/gu) || []).flatMap(token=>{
    if(!asian.test(token)) return [token];
    segmenter ??= new Intl.Segmenter(undefined,{granularity:"word"});
    return Array.from(segmenter.segment(token), p=>p.segment);
  });
}
function forms(word:string):Set<string> {
  const w=norm(word), variants=new Set([w]);
  if (/^[а-я]{4,}$/u.test(w)) {
    const tail=w.match(/(?:иями|ами|ями|ыми|ими|ого|его|ому|ему|иях|ах|ях|ов|ев|ам|ям|ой|ою|ая|ое|ые|ый|ий|ие|ию|ии|ия|ей|ью|а|я|ы|и|у|ю|е|о)$/u);
    if(tail && w.length-tail[0].length>=3) variants.add(w.slice(0,-tail[0].length));
    for(const v of [...variants]) {
      const t=Array.from(v,c=>TRANSLIT[c]??c).join("");
      // Fold a doubled final consonant only for script bridging, never as
      // approximate substring matching within a Latin/Cyrillic text.
      if(t.length>=4) variants.add("cross:"+t.replace(/([^aeiouy])\1$/u,"$1"));
    }
  } else if(/^[a-z]{3,}$/u.test(w)) {
    if(w.length>=5 && w.endsWith("ies")) variants.add(w.slice(0,-3)+"y");
    if(w.length>=4 && w.endsWith("s") && !/(ss|us|is)$/u.test(w)) variants.add(w.slice(0,-1));
    if(w.length>=6 && w.endsWith("ed")) {variants.add(w.slice(0,-2));variants.add(w.slice(0,-1));}
    if(w.length>=6 && w.endsWith("ing")) {variants.add(w.slice(0,-3)); variants.add(w.slice(0,-3)+"e");}
    for(const v of [...variants]) if(v.length>=4) variants.add("cross:"+v.replace(/([^aeiouy])\1$/u,"$1"));
  }
  return variants;
}
type Term={keys:Set<string>;name:boolean};
function makeTerms(raw:string):{terms:Term[];extras:Term[]} {
  const trimmed=raw.replace(/^\s*(?:(?:найди(?:те)?|поищи|посмотри)\s+)?(?:в (?:сети|интернете)|по интернету)(?=\s)/iu," ")
    .replace(/(?:^|\s)на просторах интернета(?=$|[\s.?!])/giu," ")
    .replace(/^\s*(?:search\s+(?:the\s+)?(?:web|internet)\s+(?:for\s+)?|look\s+up\s+)/iu," ");
  const tokens=words(trimmed), informative=tokens.filter(w=>!STOP.has(norm(w)));
  const strong:Term[]=[], extras:Term[]=[], seen=new Set<string>();
  for (const token of informative.slice(0,48)) {
    const word=norm(token);
    if(seen.has(word)) continue;
    seen.add(word);
    const name= (/^\d{4}$/u.test(word) || /^(?=.*\p{Lu})[\p{Lu}\d]{2,}$/u.test(token)
      || (token!==tokens[0] && /^\p{Lu}\p{Ll}/u.test(token)));
    (DESCRIPTOR.has(word)?extras:strong).push({keys:forms(word),name});
  }
  // An isolated descriptor (e.g. "история") can itself be the topic.
  return strong.length?{terms:strong,extras}:{terms:extras,extras:[]};
}
function evidence(text:string) {
  const tokens=words(text), all=new Set<string>();
  for (const t of tokens) for(const key of forms(t)) all.add(key);
  return all;
}
function has(set:Set<string>,term:Term) {for(const key of term.keys) if(set.has(key)) return true;return false;}
const domainMatch=(host:string,domain:string)=>host===domain || host.endsWith("."+domain);
function cleanUrl(raw:string):URL|undefined {
  try {
    const u=new URL(raw);
    if(!/^https?:$/.test(u.protocol)||u.username||u.password||!u.hostname.includes(".")||
      /(?:^|\.)(?:localhost|local|internal)\.?$/i.test(u.hostname)||
      /^(?:127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(u.hostname)) return;
    if((domainMatch(u.hostname,"duckduckgo.com") && u.searchParams.has("q")) ||
       ((domainMatch(u.hostname,"bing.com")||/^(?:www\.)?google\.[a-z.]+$/i.test(u.hostname))&&/^\/search\/?$/.test(u.pathname))) return;
    return u;
  } catch {return;}
}
function urlKey(url:URL) {
  const u=new URL(url.href); u.hash="";
  for(const key of Array.from(u.searchParams.keys())) if(/^(?:utm_.+|fbclid|gclid|msclkid)$/i.test(key))u.searchParams.delete(key);
  return u.href;
}
function withoutPromo(text:string) {
  return text.replace(/(?:подпиш(?:итесь|ись)|подписывай(?:тесь|ся)|follow us|subscribe to (?:us|our))\s+[^.!?\n]{0,100}/giu," ");
}
function score(plan:ReturnType<typeof makeTerms>,title:Set<string>,snippet:Set<string>) {
  const {terms,extras}=plan;
  if(!terms.length) return -1;
  let coverage=0,titleCount=0,snippetCount=0;
  for(const term of terms) {
    const a=has(title,term),b=has(snippet,term);
    if(a||b) coverage++;
    else if(term.name) return -1;
    if(a)titleCount++; if(b)snippetCount++;
  }
  const required=terms.length<=3 ? terms.length : Math.max(3,Math.ceil(terms.length*.67));
  if(coverage<required || (!titleCount && snippetCount<Math.min(2,terms.length)))return -1;
  const detail=extras.reduce((s,t)=>s+Number(has(title,t))*2+Number(has(snippet,t)),0);
  return 12*coverage/terms.length+6*titleCount/terms.length+3*snippetCount/terms.length+Math.min(detail,4);
}

export function selectNormalSearchHits(query:string, hits:readonly WebSearchHit[], limit=6):{hits:WebSearchHit[];discardedCount:number} {
  const sites:string[]=[];
  const raw=query.slice(0,2000).replace(/(?:^|\s)site:([^\s]+)/giu,(_,s:string)=>{
    sites.push(s.toLowerCase().replace(/\.$/,"")); return " ";
  });
  const plans=raw.split(/\s+OR\s+/u).slice(0,6).map(makeTerms);
  const best=new Map<string,{hit:WebSearchHit;score:number;idx:number}>();
  for (const [idx,hit] of hits.entries()) {
    if(!hit || typeof hit.title!=="string" || typeof hit.snippet!=="string" || typeof hit.url!=="string")continue;
    const url=cleanUrl(hit.url);
    if(!url || (sites.length && !sites.some(s=>domainMatch(url.hostname,s))))continue;
    const headline=withoutPromo(hit.title.slice(0,500)).trim(), excerpt=withoutPromo(hit.snippet.slice(0,1200)).trim();
    if(!headline && !excerpt)continue;
    // Some instant-answer APIs insert the complete request in place of a missing
    // headline; it contributes no title evidence. Provider / URL never score.
    const echo=norm(headline)===norm(query.trim()) && /^(?:найди|поищи|find|search|look up)\s/iu.test(query.trim());
    const title=evidence(echo?"":headline), snippet=evidence(excerpt);
    const relevance=Math.max(...plans.map(p=>score(p,title,snippet)));
    if(relevance<0)continue;
    const key=urlKey(url), old=best.get(key);
    if(!old||relevance>old.score)best.set(key,{hit,score:relevance,idx});
  }
  const ranked=[...best.values()].sort((a,b)=>b.score-a.score || a.idx-b.idx);
  // Overflow beyond the requested page size isn't a rejected/noisy result.
  const n=Number.isFinite(limit)?Math.max(0,Math.floor(limit)):0;
  return {hits:ranked.slice(0,n).map(item=>item.hit), discardedCount:hits.length-ranked.length};
}
