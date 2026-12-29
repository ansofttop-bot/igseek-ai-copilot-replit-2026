import { receiptHits } from "./research-notebook";
import { normalizeWebQuery } from "./normal-search-query";
import type { WebSearchHit } from "./web-search";

// This is a conservative lexical eligibility check, NOT a factual or page-content
// verifier. Only provider title/snippet fields contribute thematic evidence.
const GENERIC = new Set((
  "a an and are as at be by can do does for from has have how in is it of on or that the this to was were what when where which who why will with would " +
  "compare comparison comparing versus vs explain explanation research study information overview guide website official source sources evidence results result find search latest current today " +
  "а без в во для до за и из или к как какой какая какие на над не но о об от по под при про с со у что это где когда почему кто чем " +
  "найди поиск сравни сравнение сравнить объясни объяснение исследование исследования информация информацию сведения инфу обзор сайт официальный источник источники актуальный последние сегодня сейчас"
).split(/\s+/));
const tokenise = (s:string):string[] => s.normalize("NFKC").toLowerCase().replace(/ё/g,"е").match(/[\p{L}\p{N}]+/gu)||[];
const CITY_DESCRIPTORS=new Set(["город","городе","города","городу","городом","city","town"]);
const CYRILLIC_LATIN:Record<string,string>={
  а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",
  н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",
  щ:"shch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya"
};
function withoutPromo(text:string):string {
  // A social channel's generic subscription footer is not topical evidence.
  return text.replace(/(?:подпиш(?:итесь|ись)|подписывай(?:тесь|ся)|follow us|subscribe to (?:us|our))\s+[^.!?\n]{0,100}/giu," ");
}
function subjectWords(text:string):string[] {
  const words=Array.from(new Set(tokenise(text).filter(w=>w.length>=2&&!GENERIC.has(w))));
  const topic=words.filter(w=>!CITY_DESCRIPTORS.has(w));
  // "город Москва" identifies a city in the provider query; the word
  // "город" alone must not serve as evidence instead of its actual name.
  return topic.length&&/(?:^|\s)(?:город(?:е|а|у|ом)?|city|town)\s+\p{Lu}/u.test(text)?topic:words;
}

// Narrow inflection matching (never substring matching, never URL matching).
function stems(w:string):string[] {
  const values=[w];
  if (/^[a-z]{5,}$/.test(w)) {
    if(w.endsWith("ies")&&w.length>=6) values.push(w.slice(0,-3)+"y");
    if(w.endsWith("s")&&!w.endsWith("ss"))values.push(w.slice(0,-1));
    if(w.endsWith("ed")&&w.length>=6)values.push(w.slice(0,-2),w.slice(0,-1));
    if(w.endsWith("ing")&&w.length>=7)values.push(w.slice(0,-3),w.slice(0,-3)+"e");
  }
  if (/^[а-я]{4,}$/.test(w)) {
    const tail=w.match(/(?:иями|ями|ами|ого|ему|ому|ыми|ими|ой|ая|яя|ое|ее|ые|ие|ов|ев|ам|ям|ах|ях|ей|ью|иям|ия|ию|ии|а|я|ы|и|у|ю|е|о)$/);
    if(tail && w.length-tail[0].length>=3)values.push(w.slice(0,-tail[0].length));
  }
  // Script bridging, not same-script substring matching. A doubled final
  // consonant in a transliterated brand is often a spelling difference.
  if(/^[а-я]{4,}$/u.test(w)) {
    for(const v of [...values]) {
      const t=Array.from(v,c=>CYRILLIC_LATIN[c]??c).join("");
      if(t.length>=4)values.push("cross:"+t.replace(/([^aeiouy])\1$/u,"$1"));
    }
  } else if(/^[a-z]{4,}$/u.test(w)) {
    for(const v of [...values]) if(v.length>=4)values.push("cross:"+v.replace(/([^aeiouy])\1$/u,"$1"));
  }
  return values;
}
function matches(word:string,hay:Set<string>,exact=false):boolean {
  if(!exact)return stems(word).some(stem=>hay.has(stem));
  if(hay.has(word))return true;
  // A Latin single-term query stays exact within Latin text. A canonical
  // spelling may still be transliterated in a Cyrillic source headline.
  if(/^[a-z]{4,}$/u.test(word)) {
    const key="cross:"+word.replace(/([^aeiouy])\1$/u,"$1");
    return [...hay].some(w=>/^[а-я]{4,}$/u.test(w)&&stems(w).includes(key));
  }
  return false;
}
const stemSet = (words:string[])=>new Set(words.flatMap(stems));

export function parseResearchQuery(raw:string) {
  const domains:string[]=[];
  let invalidSite=false;
  const text=raw.replace(/(?:^|\s)site:([^\s]+)/gi,(_all,value:string)=>{
    const site=value.toLowerCase().replace(/\.$/,"");
    if(site.length<=253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(site)) domains.push(site);
    else invalidSite=true;
    return " ";
  }).trim();
  return {text,domains:Array.from(new Set(domains)),invalidSite};
}
function normalizedResearchQuery(raw:string) {
  const parsed=parseResearchQuery(raw);
  return {...parsed,text:raw.length<=4096?normalizeWebQuery(parsed.text).query:""};
}
// Keep the informative subject words first so providers do not return a homepage
// for a query starting with an organization token. Preserve any explicit site:.
export function focusedResearchQuery(raw:string):string {
  const parsed=normalizedResearchQuery(raw);
  if(parsed.invalidSite)return "";
  const parts:string[]=parsed.text.normalize("NFKC").match(/[\p{L}\p{N}]+/gu)||[];
  const meaningful=parts.filter(p=>!GENERIC.has(p.toLowerCase().replace(/ё/g,"е")));
  const content=meaningful.filter(p=>!(/^[A-Z][A-Z0-9]{2,9}$/.test(p)));
  const hints=meaningful.filter(p=>/^[A-Z][A-Z0-9]{2,9}$/.test(p));
  const terms=content.length>=2?[...content,...hints]:meaningful;
  return [...terms,...parsed.domains.map(d=>`site:${d}`)].join(" ");
}
const domainMatch=(host:string,domain:string)=>host===domain||host.endsWith("."+domain);
const isSearchPage=(u:URL,source:string)=>
  source==="DuckDuckGo Answer" ||
  (domainMatch(u.hostname,"duckduckgo.com") && u.searchParams.has("q")) ||
  (domainMatch(u.hostname,"bing.com") && /^\/search\/?$/.test(u.pathname)) ||
  (domainMatch(u.hostname,"google.com") && /^\/search\/?$/.test(u.pathname)) ||
  (domainMatch(u.hostname,"news.google.com") && /^\/(?:rss\/)?articles\//.test(u.pathname));

export function selectResearchHits(query:string,candidates:readonly WebSearchHit[],limit=6):{hits:WebSearchHit[];discardedCount:number} {
  const parsed=normalizedResearchQuery(query);
  const words=subjectWords(parsed.text);
  // Treat source acronyms typed in capitals as source hints if they correspond
  // to a returned host's domain label; don't require them as evidence terms.
  const sourceHints=new Set<string>();
  const capitals=new Set(parsed.text.match(/\b[A-Z][A-Z0-9]{2,9}\b/g)?.map(w=>w.toLowerCase())||[]);
  const unique=new Map<string,WebSearchHit[]>();
  for(const candidate of candidates) {
    const normalized=receiptHits([candidate])[0];
    if(!normalized)continue;
    const url=new URL(normalized.url);
    for(const label of url.hostname.toLowerCase().split("."))if(capitals.has(label))sourceHints.add(label);
    const key=url.href;
    const entry={...candidate,...normalized,title:candidate.title.trim()?normalized.title:"",snippet:normalized.snippet||""};
    const list=unique.get(key)||[];
    list.push(entry);
    unique.set(key,list);
  }
  const topics=words.filter(w=>!sourceHints.has(w));
  const terms=topics.length?topics:words;
  // A short request is about a particular combination, not whichever word
  // happens to match. Keep the existing partial coverage for long research
  // tasks, which intentionally gather complementary sources.
  const threshold=terms.length<=3?terms.length:Math.max(2,Math.ceil(terms.length*.45));
  const ranked:{hit:WebSearchHit;score:number;index:number}[]=[];
  let discardedCount=0,index=0;
  for(const copies of unique.values()){
    let best:{hit:WebSearchHit;score:number;index:number}|undefined;
    for(const hit of copies) {
      const url=new URL(hit.url), host=url.hostname.toLowerCase().replace(/\.$/,"");
      if(parsed.invalidSite||!terms.length||!hit.snippet||isSearchPage(url,hit.source))continue;
      if(parsed.domains.length&&!parsed.domains.some(d=>domainMatch(host,d)))continue;
      const title=tokenise(hit.title), snippet=tokenise(withoutPromo(hit.snippet));
      // Preserve exact English single-term matching (e.g. seasons is not
      // seasonal), but allow Russian case forms and script-bridged names.
      const exact=terms.length===1&&!/^[а-я]{4,}$/u.test(terms[0]);
      const titleSet=exact?new Set(title):stemSet(title), snippetSet=exact?new Set(snippet):stemSet(snippet);
      const titleMatches=terms.filter(t=>matches(t,titleSet,exact)).length;
      const snippetMatches=terms.filter(t=>matches(t,snippetSet,exact)).length;
      const both=terms.filter(t=>matches(t,titleSet,exact)||matches(t,snippetSet,exact)).length;
      // A generic landing page and title-only match cannot substantiate a claim.
      // Require actual excerpt evidence, including >=2 thematic terms overall.
      if(both<threshold||snippetMatches===0)continue;
      if(url.pathname==="/" && (snippetMatches<Math.min(2,terms.length)||snippet.length<8)) continue;
      const sourceBonus=host.split(".").some(t=>sourceHints.has(t))?1:0;
      const score=both*10+snippetMatches*4+titleMatches*3+sourceBonus;
      if(!best||score>best.score)best={hit,score,index};
    }
    if(best)ranked.push(best);else discardedCount++;
    index++;
  }
  ranked.sort((a,b)=>b.score-a.score||a.index-b.index);
  return {hits:ranked.slice(0,Math.max(0,Math.min(6,limit))).map(x=>x.hit),discardedCount};
}
