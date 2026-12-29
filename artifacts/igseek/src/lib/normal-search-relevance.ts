import type { WebSearchHit } from "./web-search";

// This ranks provider evidence (headline + excerpt), not URLs, query echoes or
// provider names. It is lexical retrieval, not a factual or semantic verifier.
const STOP = new Set((
  "а без в во для до за и из или к ко как какая какие какой кто между мне мы на над не но о об обо от по под при про с со такую у чем чего что это где когда почему " +
  "найди найдите найти поищи поищите посмотри посмотрите расскажи расскажите подскажи подскажите пожалуйста покажи покажите дай дайте узнать информацию информация инфу сведения данные " +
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
  const trimmed=raw.trim()
    .replace(/^(?:(?:пожалуйста|please)\s+)?(?:(?:найди(?:те)?|поищи(?:те)?|посмотри(?:те)?|можешь найти|find|search for)\s+)?(?:в\s+(?:сети|интернете)|по интернету|on the (?:web|internet))(?=\s)/iu," ")
    .replace(/\s+на просторах интернета[\s.?!]*$/iu," ")
    .replace(/^\s*(?:search\s+(?:the\s+)?(?:web|internet)\s+(?:for\s+)?|look\s+up\s+|что (?:это )?такое\s+|кто так(?:ой|ая|ие)\s+)/iu," ");
  const tokens=words(trimmed), informative=tokens.filter(w=>!STOP.has(norm(w)));
  const strong:Term[]=[], extras:Term[]=[], seen=new Set<string>();
  for (const token of informative) {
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
type Phrase={words:string[];exact:boolean};
type QueryPlan=ReturnType<typeof makeTerms>&{phrases:Phrase[];excluded:Phrase[];sites:string[];blockedSites:string[];broadNews:boolean};
function genericNews(raw:string) {
  const cleaned=raw.trim().replace(/^(?:найди(?:те)?|поищи(?:те)?|find|search for|show)\s+/iu,"")
    .replace(/[\s.?!]+$/u,"");
  return /^(?:(?:последние|свежие|главные|актуальные|сегодняшние|latest|recent|top|breaking|daily|current|today|today's|the)\s+)*(?:новости|news|headlines)(?:\s+(?:сегодня|today))?$/iu.test(cleaned);
}
const languageIntent = /(?:\b(?:grammar|spelling|declension|pronunciation|etymology|orthography|how to spell|how to pronounce)\b|(?<![\p{L}\p{N}])(?:грамматик[\p{L}]*|правописани[\p{L}]*|орфографи[\p{L}]*|произношени[\p{L}]*|склонени[\p{L}]*|склонять|падеж[\p{L}]*|этимологи[\p{L}]*|как правильно(?:\s+(?:писать|говорить|сказать))?)(?![\p{L}\p{N}]))/iu;
const languageHeadline = /(?:\b(?:grammar|spelling|declension|pronunciation|etymology|orthography|how to spell|how to pronounce|dictionary entry)\b|(?<![\p{L}\p{N}])(?:грамматик[\p{L}]*|правописани[\p{L}]*|орфографи[\p{L}]*|произношени[\p{L}]*|склонени[\p{L}]*|склонять|падеж[\p{L}]*|этимологи[\p{L}]*|как правильно\s+(?:писать|говорить|сказать))(?![\p{L}\p{N}])|как правильно\s*[:—–-].{0,120}(?<![\p{L}\p{N}])или(?=\s|$|[?]))/iu;
const QUOTE_END:Record<string,string[]> = {'"':['"'],"«":["»"],"“":["”"],"„":["“","”"]};
const isOpening=(c:string):boolean=>Object.prototype.hasOwnProperty.call(QUOTE_END,c);

// Keep literal quoted strings and signed operators apart from prose. In
// particular, OR inside a quoted string does not open a new alternative.
function chunks(raw:string):string[]|undefined {
  const tokens:string[]=[];
  for(let i=0;i<raw.length;){
    if(/\s/u.test(raw[i])) {i++;continue;}
    const start=i;
    while(i<raw.length && !/\s/u.test(raw[i])){
      if(isOpening(raw[i])){
        const ends=QUOTE_END[raw[i++]];
        while(i<raw.length && !ends.includes(raw[i]))i++;
        if(i===raw.length)return;
      } else if(/[»”]/u.test(raw[i]))return;
      i++;
    }
    tokens.push(raw.slice(start,i));
  }
  return tokens;
}
function siteDomain(raw:string):string|undefined {
  const value=raw.replace(/\.$/u,"").toLowerCase();
  if(!/^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u.test(value)||value.length>253)return;
  try {
    const host=new URL("https://"+value).hostname;
    if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/u.test(host))return;
    if(host.length>253)return;
    return host;
  } catch {return;}
}
function parsePlans(raw:string):QueryPlan[]|undefined {
  if(!raw||raw.length>4096)return;
  const tokens=chunks(raw);
  if(!tokens?.length||tokens.length>96)return;
  const plans:QueryPlan[]=[];
  let plain:string[]=[],phrases:Phrase[]=[],excluded:Phrase[]=[],sites:string[]=[],blockedSites:string[]=[];
  const flush=()=>{
    if(!plain.length&&!phrases.length&&!excluded.length&&!sites.length&&!blockedSites.length)return false;
    const rawPlain=plain.join(" ");
    const terms=makeTerms(rawPlain);
    if(phrases.length) {
      // A quoted subject supplies the anchor; descriptors remain ranking hints.
      if(terms.terms.every(t=>Array.from(t.keys).some(k=>DESCRIPTOR.has(k)))) {
        terms.extras.push(...terms.terms);terms.terms=[];
      }
    }
    plans.push({...terms,phrases,excluded,sites,blockedSites,broadNews:!phrases.length&&genericNews(rawPlain)});
    plain=[];phrases=[];excluded=[];sites=[];blockedSites=[];
    return true;
  };
  for(const token of tokens){
    if(token==="OR") {if(!flush()||plans.length>=12)return;continue;}
    if(token==="AND")continue;
    const site=token.match(/^(-?)site:(.*)$/iu);
    if(site){
      // A malformed or path-qualified site must never turn into an unrestricted
      // request. Multiple constraints in the same branch are conjunctive.
      const quoted=site[2].match(/^"([^"]+)"$/u);
      const host=siteDomain(quoted?quoted[1]:site[2]);
      if(!host)return;
      (site[1]?blockedSites:sites).push(host);
      continue;
    }
    const literal=token.match(/^(-?)(["«“„])([\s\S]*)$/u);
    if(literal){
      const ends=QUOTE_END[literal[2]];
      const end=Array.from(literal[3]).findIndex(c=>ends.includes(c));
      if(end<0)return;
      const chars=Array.from(literal[3]);
      if(!/^[.,;:!?]*$/u.test(chars.slice(end+1).join("")))return;
      const items=words(chars.slice(0,end).join(""));
      if(!items.length||items.length>64)return;
      (literal[1]?excluded:phrases).push({words:items,exact:true});
      continue;
    }
    // Do not silently relax complex/ambiguous quote or Boolean group syntax.
    if(/["«»“”„]/u.test(token)||(tokens.includes("OR")&&/[()]/u.test(token)))return;
    // A minus attached to a word is an exclusion, not a required concept;
    // a dash in a hyphenated product name or a signed number is not.
    if(/^-\p{L}/u.test(token)){
      const items=words(token.slice(1));
      if(items.length)excluded.push({words:items,exact:false});
      continue;
    }
    plain.push(token);
  }
  if(!flush())return;
  return plans;
}
function phraseIn(tokens:string[],phrase:Phrase):boolean {
  const length=phrase.words.length;
  if(length>tokens.length)return false;
  const keys=phrase.exact?[]:phrase.words.map(w=>forms(w));
  for(let i=0;i<=tokens.length-length;i++){
    if(phrase.words.every((q,j)=>phrase.exact
      ?norm(q)===norm(tokens[i+j])
      :Array.from(forms(tokens[i+j])).some(k=>keys[j].has(k))))return true;
  }
  return false;
}
function score(plan:QueryPlan,title:Set<string>,snippet:Set<string>) {
  const {terms,extras}=plan;
  if(!terms.length) return plan.phrases.length?18:-1;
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
  const plans=parsePlans(query);
  if(!plans)return {hits:[],discardedCount:hits.length};
  const best=new Map<string,{hit:WebSearchHit;score:number;idx:number}>();
  const wantsLanguage=languageIntent.test(query);
  for (const [idx,hit] of hits.entries()) {
    if(!hit || typeof hit.title!=="string" || typeof hit.snippet!=="string" || typeof hit.url!=="string")continue;
    const url=cleanUrl(hit.url);
    if(!url)continue;
    const headline=withoutPromo(hit.title.slice(0,500)).trim(), excerpt=withoutPromo(hit.snippet.slice(0,1200)).trim();
    if(!headline && !excerpt)continue;
    // Some instant-answer APIs insert the complete request in place of a missing
    // headline; it contributes no title evidence. Provider / URL never score.
    const echo=norm(headline)===norm(query.trim()) && /^(?:найди|поищи|find|search|look up)\s/iu.test(query.trim());
    const exposedTitle=echo?"":headline;
    const title=evidence(exposedTitle), snippet=evidence(excerpt);
    const ht=words(exposedTitle), st=words(excerpt);
    const rawTitle=words(hit.title.slice(0,500)), rawSnippet=words(hit.snippet.slice(0,1200));
    const relevance=Math.max(...plans.map(p=>{
      if(!p.sites.every(s=>domainMatch(url.hostname,s))||p.blockedSites.some(s=>domainMatch(url.hostname,s)))return -1;
      if(p.excluded.some(x=>phraseIn(rawTitle,x)||phraseIn(rawSnippet,x)))return -1;
      if(!p.phrases.every(x=>phraseIn(ht,x)||phraseIn(st,x)))return -1;
      // A user asking for general news supplied no thematic keyword. A
      // genuine news-provider result is eligible by intent, not by requiring
      // every headline to literally say "latest news". Never permit echoes.
      if(p.broadNews) {
        const authentic=new Set(["Google News","Bing News","DuckDuckGo News"]).has(hit.source);
        const titleIsTopic=genericNews(exposedTitle);
        return authentic&&ht.length>=2&&!titleIsTopic?15+Math.min(st.length,60)/60:-1;
      }
      const base=score(p,title,snippet);
      if(base<0)return -1;
      const literalBonus=Math.min(3,p.phrases.filter(x=>phraseIn(ht,x)).length*1.5);
      const grammarPenalty=!wantsLanguage&&languageHeadline.test(exposedTitle)?5:0;
      return Math.max(.1,base+literalBonus-grammarPenalty);
    }));
    if(relevance<0)continue;
    const key=urlKey(url), old=best.get(key);
    if(!old||relevance>old.score)best.set(key,{hit,score:relevance,idx});
  }
  const ranked=[...best.values()].sort((a,b)=>b.score-a.score || a.idx-b.idx);
  // Overflow beyond the requested page size isn't a rejected/noisy result.
  const n=Number.isFinite(limit)?Math.max(0,Math.floor(limit)):0;
  return {hits:ranked.slice(0,n).map(item=>item.hit), discardedCount:hits.length-ranked.length};
}
