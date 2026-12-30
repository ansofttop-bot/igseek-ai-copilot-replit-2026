// Server-only intent and model draft validation. No model output decides action.
import type {CreatorChatKind,CreatorProposal} from "./creator-chat-contract.ts";
import {parseCreatorPoll} from "./creator-poll-contract.ts";
const controls=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;
const trimText=(v:unknown,max=4000)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=max&&!controls.test(v)?v.trim():null;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
export function validateCreatorProposal(kind:CreatorChatKind,value:unknown):CreatorProposal|null{
 if(!object(value))return null;
 if(kind!=="poll"){
  const text=trimText(value.text);return value.type==="telegram"&&value.kind===kind&&exact(value,["type","kind","text"])&&text?{type:"telegram",kind,text}:null;
 }
 if(value.type!=="poll"||!exact(value,["type","kind","delivery","title","options"]))return null;
 try{const parsed=parseCreatorPoll({action:"draft",delivery:value.delivery,title:value.title,kind:value.kind,options:value.options});
  if(parsed.action!=="draft")return null;return {type:"poll",kind:parsed.kind,delivery:parsed.delivery??"optional",title:parsed.title,options:parsed.options};}catch{return null;}
}
const multi=/(?:\s(?:и|and|y|et|ثم|و)\s+|[;\n]\s*)(?:отправь|опубликуй|создай|send|publish|create|envía|publica|crea|envoie|publie|crée|أرسل|انشر|أنشئ)(?:\s|:)/iu;
const undesired=/(?:\b(?:don't|do not|never|example|perhaps|if|unless)\b|(?:^|\s)(?:не|если|пример|цитата|может быть)\s|\b(?:no envíes|no publiques|si|ejemplo|ne pas|ne publie pas|si vous|exemple)\b|(?:لا ترسل|لا تنشر|إذا|مثال))/iu;
const unknownTarget=/(?:^|\s)(?:в(?:\s+\S+){0,2}\s+(?:канал|группу|чат)|пользователю|владельцу|(?:to|a|à) (?:the )?@?\S+|إلى)(?:$|\s)/iu;
const heads={
 idea:/^(?:отправь(?:\s+(?:владельцу(?:\s+igseek)?|в личку))?(?:\s+сообщение(?=\s*:))?|send(?:\s+(?:to (?:the )?owner(?: of igseek)?|privately))?|envía(?:\s+(?:al propietario|en privado))?|envoie(?:\s+(?:au propriétaire|en privé))?|أرسل(?:\s+(?:إلى المالك|بشكل خاص))?)\s*/iu,
 post:/^(?:опубликуй(?:\s+(?:в (?:официальный )?канал(?:\s+igseek)?|в канале(?:\s+igseek)?))?|отправь\s+в канал|publish(?:\s+(?:to (?:the )?channel|in (?:the )?channel))?|post|publica(?:\s+en el canal)?|publie(?:\s+sur le canal)?|انشر(?:\s+(?:في القناة|إلى القناة))?)\s*/iu,
};
function payloadAfterHead(text:string,head:RegExp):string|null{
 const m=head.exec(text);if(!m||m[0].length===0||m[0].length===text.length)return null;
 // A matched verb must be separate from the next word. Quoted and colon-delimited
 // text is the exact user payload, not a model instruction.
 const rest=text.slice(m[0].length).trim();if(!rest)return null;
 const boundary=/\s$/.test(m[0])||/^[:«“"「]/.test(rest);if(!boundary)return null;
 if(rest.startsWith(":")){const v=rest.slice(1).trim();return v&&!multi.test(v)?v:null;}
 const quote=rest.match(/^(?:«([\s\S]+)»|“([\s\S]+)”|"([\s\S]+)"|「([\s\S]+)」)$/u);if(quote)return quote.slice(1).find(Boolean)??null;
 // The only undelimited direct messages are unambiguous short greetings.
 // Everything else (a recipient, time, follow-up, or imperative) is a draft
 // or clarification. The colon/quotes explicitly delimit exact literal text.
 if(/^(?:привет|здравствуй|здравствуйте|спасибо|спасибо большое|доброе утро|добрый день|добрый вечер|пока|ок|хорошо|hello|hi|hey|thanks|thank you|good morning|good evening|ok|hola|gracias|buenos días|salut|bonjour|merci|bonsoir|مرحبا|مرحباً|شكرا|شكرًا|صباح الخير)[.!]?$/iu.test(rest))return rest;
 return null;
}
export function creatorDirectCommand(kind:CreatorChatKind,text:string):CreatorProposal|null{
 const input=text.trim();if(!input||controls.test(input)||/^[«“"'`「]/.test(input))return null;
 if(kind!=="poll"){
  const value=payloadAfterHead(input,heads[kind]);return value?validateCreatorProposal(kind,{type:"telegram",kind,text:value}):null;
 }
 // Fixed explicit grammar; absent/ambiguous options are only a proposal.
 const match=input.match(/^(?:создай|опубликуй|create|publish|crea|publica|crée|publie|أنشئ|انشر)\s+([^:\n]+):\s*([\s\S]+)$/iu);
 if(!match)return null;const label=match[1].trim().toLowerCase(),body=match[2].trim();if(!body||multi.test(body))return null;
 if(/^(?:уведомление|announcement|notice|notificación|aviso|annonce|notification|إشعار)$/iu.test(label))return validateCreatorProposal(kind,{type:"poll",delivery:"notice",kind:"text",title:body,options:[]});
 if(/^(?:опрос со свободным ответом|free.text (?:poll|survey)|encuesta de respuesta libre|sondage à réponse libre|استطلاع بإجابة حرة)$/iu.test(label))return validateCreatorProposal(kind,{type:"poll",delivery:"optional",kind:"text",title:body,options:[]});
 const required=/^(?:обязательный опрос|required (?:poll|survey)|encuesta obligatoria|sondage obligatoire|استطلاع إلزامي)$/iu.test(label);
 if(!required&&!/^(?:опрос|poll|survey|encuesta|sondage|استطلاع)$/iu.test(label))return null;
 const [title,...options]=body.split("|").map(x=>x.trim());return validateCreatorProposal(kind,{type:"poll",delivery:required?"required":"optional",kind:"choice",title,options});
}
// Compose AND dispatch only when the original user explicitly commands both.
// A general "write a post" or “how to publish?” is never direct authority.
export function creatorGeneratedSendIntent(kind:CreatorChatKind,text:string):boolean{
 const t=text.trim();if(!t||t.endsWith("?")||undesired.test(t)||/[«»“”"`「」]/.test(t)||/(?:^|\s)(?:завтра|послезавтра|через|вечером|утром|с утра|позже|сначала|когда|после|только|при условии|tomorrow|later|after|when|only|once|before|in an hour|tonight|mañana|después|cuando|solo|demain|ensuite|après|quand|seulement|غدًا|غدا|لاحقًا|لاحقا|عندما|بعد|فقط)(?:$|\s|[,.!?])/iu.test(t)||/(?:(?:в|для)\s+(?:другой|другого|любого|любой|чужого|чужой)\s+(?:чат|чата|канал|канала|группу|группы)|(?:to|in)\s+(?:another|any|different|private)\s+(?:chat|channel|group)|в\s+личку|to\s+(?:me|someone)|@[a-z0-9_]+)/iu.test(t))return false;
 if(kind==="post"&&/(?:^|\s)(?:(?:в|на|для)\s+(?:(?:\S+\s+){0,2})(?:канал(?:е|а)?|чат(?:е|а)?|групп[еу]))(?:$|\s)|(?:\b(?:in|to|for|on)\s+(?:\S+\s+){0,3}(?:channel|chat|group)\b)|(?:en|dans|sur)\s+(?:\S+\s+){0,3}(?:canal|groupe|grupo)\b|(?:في|إلى)\s+القناة/iu.test(t))return false;
 if(/\b\d{1,2}:\d{2}\b/.test(t))return false;
 if(kind==="post")return /^(?:опубликуй\s+(?:пост|объявление|новость)\s+(?:о|об|про)\s+[^;\n]+|publish\s+(?:a |an )?(?:post|announcement)\s+about\s+[^;\n]+|publica\s+(?:un |una )?(?:post|anuncio|publicación)\s+sobre\s+[^;\n]+|publie\s+(?:un |une )?(?:post|annonce|publication)\s+sur\s+[^;\n]+|انشر\s+(?:منشورًا|منشورا|منشور|إعلانًا|إعلانا)\s+عن\s+[^;\n]+)$/iu.test(t)&&!multi.test(t)||/^(?:напиши|составь|подготовь)\s+(?:пост|объявление)\s+[^;\n]+\s+и\s+опубликуй(?:\s+его)?[.!]?$/iu.test(t)&&!/(?:и\s+отправь|и\s+создай|в\s+группу|в\s+личку)/iu.test(t)||/^(?:write|draft)\s+(?:a |an )?(?:post|announcement)\s+[^;\n]+\s+and\s+publish(?:\s+it)?[.!]?$/iu.test(t)&&!/(?:and\s+send|and\s+create)/iu.test(t);
 if(kind==="idea")return /^(?:напиши|составь|подготовь)\s+(?:сообщение|идею)\s+(?:о|об|про)\s+[^;\n]+\s+и\s+отправь(?:\s+(?:его|её|ее))?\s+владельцу(?:\s+igseek)?[.!]?$/iu.test(t)&&!/(?:в\s+канал|в\s+группу|и\s+опубликуй|и\s+создай|другу|подруге|маме|другому)/iu.test(t)||/^(?:write|draft)\s+(?:a )?(?:message|idea)\s+about\s+[^;\n]+\s+and\s+send(?:\s+it)?\s+to (?:the )?owner(?: of igseek)?[.!]?$/iu.test(t)&&!/(?:and\s+publish|and\s+create|my\s+friend|someone\s+else)/iu.test(t);
 return false;
}
export function creatorStatusQuestion(text:string):boolean{
 return /^(?:работает(?:\s+ли)?|ты\s+работаешь|всё\s+работает|все\s+работает|на\s+связи|(?:что|как)\s+(?:ты\s+)?(?:умеешь|работает)|(?:does\s+it|do\s+you)\s+work|is\s+it\s+working|what\s+can\s+you\s+do|[¿]?funciona|qué\s+puedes\s+hacer|ça\s+(?:marche|fonctionne)|que\s+peux-tu\s+faire|هل\s+يعمل|هل\s+تعمل)[?؟!.\s]*$/iu.test(text.trim());
}
export function decodeCreatorResponse(kind:CreatorChatKind,raw:string){
 try{const cleaned=raw.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");const v=JSON.parse(cleaned);if(!object(v)||!exact(v,["reply","proposal"]))return null;const reply=trimText(v.reply,1200);if(!reply)return null;const proposal=v.proposal===null?null:validateCreatorProposal(kind,v.proposal);if(v.proposal!==null&&!proposal)return null;if(/(?:\b(?:sent|published|posted|delivered|created)\b.{0,30}\b(?:successfully|already|to (?:the )?channel)\b|(?:уже\s+)?(?:отправлено|отправил|отправила|опубликовано|опубликовал|опубликовала|опрос создал)|(?:enviado|publicado|envoyé|publié|تم الإرسال|تم النشر))/iu.test(reply))return null;return {reply,proposal};}catch{return null;}
}
