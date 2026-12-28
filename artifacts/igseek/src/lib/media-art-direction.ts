// Pick once per new generation. The chosen values travel with the request/spec:
// retries, previews and exports must not roll a second look.
const looks = [
  {name:"botanical editorial", bg:"#132821", fg:"#f4f4dd", accent:"#a8cf7c", motion:"float"},
  {name:"sunlit printed paper", bg:"#fff1d2", fg:"#28232c", accent:"#8c4c15", motion:"folio"},
  {name:"blue hour", bg:"#18283c", fg:"#eaf3fc", accent:"#7ec5e5", motion:"float"},
  {name:"plum gallery", bg:"#33243a", fg:"#fff0ef", accent:"#e4a5d6", motion:"folio"},
  {name:"indigo risograph", bg:"#eae8ff", fg:"#211b43", accent:"#514b94", motion:"slash"},
  {name:"ocean atlas", bg:"#e5f4ed", fg:"#183637", accent:"#216968", motion:"folio"},
  {name:"ember cinema", bg:"#291e1c", fg:"#fff0df", accent:"#f1a480", motion:"shutter"},
] as const;
const named = [
  [/(?:красн|\bred\b|crimson|scarlet)/iu,"#d13242"],
  [/(?:син(?:и[йемх]|яя|ег|ем|юю)|голуб|\bblue\b|navy)/iu,"#477bd4"],
  [/(?:зел[её]н|\bgreen\b|emerald)/iu,"#358967"],
  [/(?:розов|\bpink\b)/iu,"#cd6d9c"],
  [/(?:оранжев|\borange\b)/iu,"#db8736"],
  [/(?:фиолетов|лилов|\bpurple\b|\blilac\b)/iu,"#9261c8"],
  [/(?:ж[её]лт|\byellow\b)/iu,"#dcc638"],
  [/(?:серебрист|\bsilver\b)/iu,"#afbbc5"],
] as const;
const explicitLook = /(?:в\s+стил[ея]|стил[ьея](?:\s*[:=]|\s+как)|\bstyle\b|palette|палитр|цветов[а-яё]*\s+гамм|акварел|watercolou?r|пастел|\bpastel|ретро|\bretro|аниме|anime|реалист|realism|realistic|кинематограф|cinematic|монохром|monochrom|black[ -]and[ -]white|ч[её]рно[ -]бел|минимализ|minimalis|карикатур|cartoon|рисунк[аи]\s+карандаш|карандаш|pencil|oil painting|масл(?:ом|ян)|киберпанк|cyberpunk|pixel art|пиксель|3d|3д|рендер|render|силуэт|silhouette|#(?:[\da-f]{6}|[\da-f]{3})\b)/iu;
const photo = /(?:фото|снимок|фотк|\bphoto(?:s|graph\w*)?\b|camera|lens|камер[уы]|объектив)/iu;
const photos = ["documentary framing and true-to-life light","an editorial photograph with soft, natural highlights","a carefully composed photographic frame with gentle tonal separation","a candid photographic perspective with subtle film grain"];
const images = ["a layered cut-paper illustration","an editorial gouache illustration","a naturalistic photographic study","a textured screen print","a carefully lit miniature diorama","an expressive ink and wash illustration"];
const pick = <T>(a:readonly T[], rng:()=>number)=>a[Math.min(a.length-1,Math.max(0,Math.floor(rng()*a.length)))];
const randomRequest = /(?:в (?:произвольном|любом|случайном) стиле|(?:random|any) style)/giu;
const negative = /(?:без|кроме|исключи(?:ть)?|не используй|никак[а-яё]*|without|avoid|except|not|\bno)\s+(?:(?:оттенк[а-яё]*|цвет[а-яё]*|любо[а-яё]*|the|any|shades? of)\s+){0,2}$/iu;
function mentionsColor(brief:string, re:RegExp){
  const found=re.exec(brief); if(!found || negative.test(brief.slice(0,found.index))) return false;
  // A red panda, a blue sky, or a white fox isn't a request to tint the whole picture.
  const before=brief.slice(0,found.index), after=brief.slice(found.index+found[0].length).replace(/^[а-яё]+/iu,"");
  const colorLabel=/(?:палитр[а-яё]*|гамм[а-яё]*|тон(?:ах|ов)|стил[еья]|оттенк[а-яё]*|цвет[а-яё]*|фон(?:е|ом)?|постер|плакат|palettes?|scheme|duotone|gradient|background|theme|tint|hues?|accent|poster|monochrom[ea])/iu;
  // Look next to the colour, not for incidental words elsewhere (a red panda in a forest).
  if(new RegExp("^(?:\\s+(?:гоночный|racing|цветовой))*\\s+"+colorLabel.source,"iu").test(after))return true;
  if(new RegExp(colorLabel.source+"(?:\\s+(?:в|in|of|is|of the|цвета))?[\\s:=–-]*$","iu").test(before))return true;
  if(/(?:all in|entirely in|shades of|tones of|dominant|преимущественно|полностью в)\s*$/iu.test(before) || /^\s*[.!?]?$/u.test(after)&&/(?:^|\s)(?:в|in)\s*$/iu.test(before))return true;
  return /^(?:\s*[-/]\s*|\s+(?:и|and|with)\s+)/iu.test(after) && named.some(([other])=>other!==re&&other.test(after.slice(0,35)));

}
const monoRE=/(?:монохром|monochrom|black[ -]and[ -]white|ч[её]рно[ -]бел)/iu;
function positiveMono(brief:string){const m=monoRE.exec(brief);return !!m&&!negative.test(brief.slice(0,m.index));}
export function hasVisualDirection(instruction:string):boolean {
  const clean=instruction.replace(randomRequest,"");
  const m=explicitLook.exec(clean);
  return !!m&&!negative.test(clean.slice(0,m.index)) || named.some(([re])=>mentionsColor(clean,re)) ||
    /(?:кинонуар|film noir|noir|пл[её]ночн|vintage|винтаж|градиент|duotone|collage|коллаж|geometric|геометрич|\bsepia|сепи[яи]|узор|печатн|silkscreen|art deco|арт.деко|baroque|барокко|oil on canvas|т[её]мн[а-яё]* фон|светл[а-яё]* фон|\b(?:light|dark) background\b)/iu.test(clean);
}
export function imageArtDirection(prompt:string, instruction=prompt, rng:()=>number=Math.random):string {
  // The tool may have translated "a fox" into "a fox in red cyberpunk lighting".
  // For a self-contained request use the human's words, not this invented styling.
  const source=instruction.trim() || prompt;
  const needsContext=/(?:такую же|как (?:выше|обсуждали)|из описания|по (?:нашему|этому) описанию|эту сцену|к (?:нему|ней|отч[её]ту)|по (?:рассказу|сюжету)|as (?:above|discussed|described)|this scene|from the (?:story|description)|for (?:the|this) report)/iu.test(source);
  const primary=source!==prompt && needsContext ? source + "\nSubject details from context (not a style instruction): " + prompt : source;
  if(hasVisualDirection(source))return primary;
  const direction=pick(photo.test(source)?photos:images,rng);
  return primary + "\nOptional art direction, only where the brief leaves it open: " + direction + ". Keep requested medium, subject colors, lighting, composition and exclusions unchanged.";
}
/** The URL provider caps text length. Keep subject and requested closing constraints
 * plus this generation's existing direction, without rerolling on retry. */
export function compactImagePrompt(text:string, max=1500):string{
  if(text.length<=max)return text;
  const marker=text.lastIndexOf("\nOptional art direction, only where the brief leaves it open: ");
  const tail=marker<0 ? "" : text.slice(marker);
  const brief=marker<0?text:text.slice(0,marker), room=max-tail.length-3;
  // Slicing by code points avoids breaking an emoji/surrogate pair before URL encoding.
  const chars=Array.from(brief);
  if(chars.length<=room)return brief+tail;
  const right=Math.min(250,Math.max(0,Math.floor(room/3)));
  return chars.slice(0,room-right).join("")+" … "+(right?chars.slice(-right).join(""):"")+tail;
}
export function reusesImageHistory(instruction:string):boolean {
  const s=instruction.replace(/^\/(?:img|imagine)\s+/iu,"").trim();
  if(/(?:не\s+(?:используй|повторяй)\s+(?:предыдущ|прошл|тот же)|(?:not|without|don't use)\s+(?:the\s+)?(?:previous|same)|с нуля|from scratch)/iu.test(s))return false;
  return /(?:в (?:том же|его|таком же) стиле|по (?:(?:этому|прошлому|предыдущему) (?:фото|изображ|кадру|образцу)|референсу)|на основе (?:этого|предыдущего|прошлого) (?:фото|изображ|кадра)|(?:using|based on|like) (?:this|the previous|the last) (?:image|photo|picture)|\b(?:in (?:the )?same style|same style as before)\b|^(?:измени|переделай|отредактируй|перекрась|отретушируй|дорисуй|перерисуй|edit|recolor|modify|retouch|restyle)\s|^(?:добавь|убери|замени|сделай|make|change|remove)\s+(?:его|е[её]|фон|цвет фона|ярче|светлее|темнее|the background|it brighter|it darker))/iu.test(s);
}
export function videoArtDirection(brief:string,rng:()=>number=Math.random){
  const narrowExcludedWarm=/(?:без|исключи|не используй|without|avoid|no)\s+(?:красн|red)/iu.test(brief);
  const base=pick(narrowExcludedWarm ? looks.filter(l=>l.name!=="ember cinema") : looks,rng);
  const hex=brief.match(/#[\da-f]{6}\b|#[\da-f]{3}\b/iu);
  let override=hex&&!negative.test(brief.slice(0,hex.index))?hex[0]:undefined;
  if(!override)for(const [re,color] of named){if(mentionsColor(brief,re)){override=color;break;}}
  if(positiveMono(brief))return {name:"monochrome",bg:"#181818",fg:"#f3f3f3",accent:override||"#b9b9b9",motion:"folio" as const, hardAccent:true};
  if(override)return {name:"requested palette",bg:"#15151b",fg:"#fbfaf6",accent:override,motion:base.motion,hardAccent:true};
  return {...base,hardAccent:false};
}
