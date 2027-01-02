// Display metadata, not generated inference. Exact full-turn patterns only: a compound
// question, an unrelated model question, examples or quoted text go to the actual model.
type Turn=Readonly<{role:"user"|"assistant";content:string}>;
const clean=(s:string)=>s.toLowerCase().replace(/ё/g,"е").trim().replace(/[?.!]+$/u,"").replace(/\s+/gu," ").trim();
const direct=/^(?:(?:ты |а ты )?что (?:ты )?за (?:модель|нейросеть)|(?:какая|какой) ты (?:модель|нейросеть)|кто ты(?: такая| такой)?|как (?:ты называешься|тебя зовут)|(?:кто (?:тебя (?:создал|разработал|обучил)|твой разработчик))|(?:на (?:чем|какой (?:модели|базе)) ты (?:основан[а]?|построен[а]?|обучен[а]?))|какая (?:у тебя (?:база|базовая модель)|твоя (?:база|базовая модель))|ты (?:qwen|квен)(?:[ -]?[\d.]+b?)?|who are you|what (?:model|ai) are you(?: based on)?|what (?:is|['’]s) your (?:name|base model)|what are you based on|who (?:made|developed|trained) you|are you qwen)$/u;
const follow=/^(?:а (?:базовая(?: модель)?|база|на чем основана?|кто разработал)|(?:and )?(?:the base model|what about the base model))$/u;
export function isOriginIdentityTurn(messages:readonly Turn[]){
  const q=clean(messages.at(-1)?.content??"");if(!q||q.length>110)return false;
  return direct.test(q)||(follow.test(q)&&messages.length>=3&&messages.at(-2)?.role==="assistant"&&
    messages.at(-3)?.role==="user"&&direct.test(clean(messages.at(-3)!.content)));
}
export function originIdentityCard(userText:string){
  return /\p{Script=Cyrillic}/u.test(userText)
    ?"Справка IGseek: IGseek Origin 14B V1. Это экспериментальная модель, дообученная командой IGseek. Детали базовой модели не публикуются."
    :"IGseek model info: IGseek Origin 14B V1 is an experimental model fine-tuned by the IGseek team. Its underlying model details are not public.";
}
// Narrow guard for unrequested self-identification, not a ban on factual discussion of another model.
// Do not process inline/block quotes or code as if they were the assistant identifying itself.
const attribution=/^(?:я(?:\s*[,–—-]\s*|\s+)(?:(?:языковая|большая|нейронная|искусственная|дообученная)\s+)*(?:(?:модель|нейросеть)(?:\s*[,–—-]\s*|\s+))?(?:семейства |от |на (?:базе|основе) |основан(?:а|ная|ный)? на |(?:создан|разработан)(?:а|ная|ный)? (?:компанией )?|обучен[а]? (?:компанией )?)?(?:qwen|квен|alibaba|tongyi|chatgpt|openai|deepseek)|(?:моя (?:базовая модель|база|архитектура)|мой разработчик)\s*(?:[:–—-]|это)?\s*(?:qwen|квен|alibaba|tongyi|chatgpt|openai|deepseek)|i(?: am|['’]m| was)\s+(?:(?:an? |the )?(?:large |ai |language |assistant )*(?:model )?(?:(?:built|based|fine-tuned|trained|developed|created) (?:on |by )?)?(?:alibaba|qwen|tongyi|chatgpt|openai|deepseek))|my (?:base model|underlying model|developer) (?:is |was )?(?:alibaba|qwen|tongyi|chatgpt|openai|deepseek))(?:[0-9]+(?:\.[0-9]+)*)?(?:[-_][\p{L}\d]+)*(?=[\s\p{P}]|$)/iu;
// Keep the legitimate IGseek identity in an appositive ("Я IGseek Origin … — модель на основе …").
// Only remove its own provenance clause. Never span a sentence, a comparison or another assertion.
const brandedBase=/^((?:я\s+|i(?: am|['’]m)\s+)igseek origin(?:\s+\d{1,3}b)?(?:\s+v\d+(?:\.\d+)*)?(?:\s*[,–—-]\s*(?:(?:экспериментальная|дообученная)\s+)*(?:(?:версия|вариант|сборка)\s+)?модел[ьи]|\s*[,–—-]\s*(?:an?\s+)?(?:(?:experimental|fine[- ]tuned|language)\s+)*model)?)[ \t]+(?:на (?:основе|базе)|based on|built on|fine-tuned from)\s+(?:qwen|квен|alibaba(?:['’]s)? qwen|tongyi)(?:[0-9]+(?:\.[0-9]+)*)?(?:[-_][\p{L}\d]+)*(?=[\s\p{P}]|$)/iu;
export function sanitizeOriginSelfAttribution(text:string,query:string){
  // Bare first-person statements may themselves be the requested translation, quotation or role.
  if(/^(?:пожалуйста[, ]+)?(?:переведи(?:те)?(?!\s+[+.-]?\d)|процитируй(?:те)?|приведи(?:те)? пример|отыграй(?:те)?|сыграй(?:те)? роль|напиши(?:те)? (?:цитату|пример|реплику)|translate|quote|give (?:me )?an example|roleplay|role-play|play the role)(?=[:\s])/iu.test(query.trim()))
    return {text,changed:false};
  let fenced=false,changed=false;
  const lines=text.split("\n").map(line=>{
    if(/^\s*(?:```|~~~)/u.test(line)){fenced=!fenced;return line;}
    if(fenced||/^\s*(?:>|\x60|[«“"])/u.test(line))return line;
    return line.split(/(?<=[.!?])(?=\s+\S)/u).map(sentence=>{
      const lead=sentence.trimStart(),brand=brandedBase.exec(lead);
      if(brand){changed=true;return sentence.slice(0,sentence.length-lead.length)+brand[1]+lead.slice(brand[0].length);}
      const m=attribution.exec(lead);if(!m)return sentence;
      const leading=sentence.match(/^\s*/u)?.[0]??"", tail=sentence.trimStart().slice(m[0].length);
      // Correct only the self-identifying clause. Preserve the rest of the answer verbatim
      // (clauses after a comma/semicolon or subsequent data must not disappear).
      const ru=/\p{Script=Cyrillic}/u.test(query);changed=true;
      return leading+(ru?"Я IGseek Origin, ассистент команды IGseek":"I am IGseek Origin, the IGseek team’s assistant")+(tail||".");
    }).join("");
  });
  return {text:lines.join("\n"),changed};
}
