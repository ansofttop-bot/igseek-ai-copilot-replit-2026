// Device and API independently scope generated input to an explicitly requested AI
// conversation. Neither a screen label nor a planner response can grant permission.
const aliases = [
  /(?:^|[^\p{L}\p{N}])(?:deep\s?seek|дип[\s-]?с[ие]к[а-яё]*)(?=$|[^\p{L}\p{N}])/iu,
  /(?:^|[^\p{L}\p{N}])(?:chat\s?gpt|чат[\s-]?(?:гпт|джипити))(?=$|[^\p{L}\p{N}])/iu,
  /(?:^|[^\p{L}\p{N}])(?:claude|кл[оа]у?д[а-яё]*)(?=$|[^\p{L}\p{N}])/iu,
];
const names:Record<string,number>={один:1,одну:1,одна:1,одно:1,одной:1,два:2,две:2,двух:2,три:3,трех:3,четыре:4,четырех:4,пять:5,пяти:5,пятью:5,шесть:6,шести:6,семь:7,семи:7,восемь:8,восьми:8,девять:9,девяти:9,десять:10,десяти:10,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,двадцать:20,тридцать:30,сорок:40,пятьдесят:50,сто:100,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50};
const quoted=/```[\s\S]*?(?:```|$)|«[^»]*(?:»|$)|"[^"]*(?:"|$)|“[^”]*(?:”|$)|`[^`]*(?:`|$)|‘[^’]*(?:’|$)|(?:^|[\s:=(,])'[^']*(?:'|$)/gu;
const units="(?:фраз[а-яё]*|сообщени[а-яё]*|реплик[а-яё]*|ответ[а-яё]*|обмен[а-яё]*|ход(?:а|ов)?|вопрос[а-яё]*|раз(?:а|ов)?|questions?|times?|turns?|phrases?|messages?|exchanges?|rounds?)";
const atom="(?:\\d+|"+Object.keys(names).join("|").replace(/трех|четырех/gu, x=>x.replace("е","[её]"))+")";
function firstLine(raw:string){return raw.split(/\r?\n/u,1)[0];}
function quantities(goal:string){
  // Mask rather than strip: capture indices always refer to the original JS
  // string, even if a quoted example contains emoji or another turn count.
  const text=firstLine(goal).replace(quoted,x=>" ".repeat(x.length));
  const re=new RegExp("(^|[\\s,:;-])("+atom+"(?:[ -]+"+atom+"){0,3})[\\s-]+"+units+"(?=$|[\\s,.!?;-])","giu");
  return [...text.matchAll(re)].map(m=>{
    const tokens=m[2].toLowerCase().replace(/ё/gu,"е").split(/[ -]+/u).map(x=>/^\d+$/.test(x)?Number(x):names[x]);
    const turns=tokens.length===1 ? tokens[0] : tokens.length===2 && tokens[0]>=20 && tokens[0]%10===0 &&
      tokens[1]>0 && tokens[1]<10 ? tokens[0]+tokens[1] : 0;
    const start=m.index!+m[1].length;return {turns,span:[start,start+m[2].length] as const};
  });
}
function authorityText(raw:string){
  return raw.normalize("NFKC").toLowerCase().replace(/ё/g,"е")
    // App-name quotes do not turn an otherwise explicit launch into an example.
    .replace(/[«"“](deep\s?seek|дипсик|chat\s?gpt|чат\s?гпт|claude|клод)[»"”]/giu,"$1")
    .replace(quoted," ").replace(/\s+/gu," ").trim();
}
// A destination and a *positive dialogue imperative* are both necessary. A
// mention, general app launch, quoted example or instruction not to send isn't.
export function dialogueRequest(goal:string,app:string):{turns:number}|null{
  const s=authorityText(firstLine(goal)).replace(/^(?:igseek action\s*[:—-]\s*|\/phone\s+|на телефоне\s*[:—-]\s*|on my phone\s*[:—-]\s*)/iu,"")
    .replace(/^(?:(?:привет|приветик|hi|hello|hey|пожалуйста|please|can you|можешь)[\s,:.!?-]+)+/iu,"");
  const vetoText=authorityText(goal);
  const target=aliases.find(re=>re.test(app));
  if(!target||!target.test(s))return null;
  if (/(?:^|[\s,:;])(?:не\s+(?:(?:надо|нужно|стоит|можно|хочу|смей)\s+)?(?:начин|начни|завод|заведи|веди|вест|говор|обща|отправ|пиш|писа|посыл|ввод|введ|делай|делать|трог|запуск|открыва)|нельзя|запрещаю|черновик|без отправки|don['’]t\s+(?:send|start|have|write|type|talk|chat|open)|do not\s+(?:send|start|have|write|type|talk|chat|open)|never send|draft(?:s)?(?=\W|$)|without sending|before sending)/iu.test(vetoText))return null;
  if(/(?:^|[\s,:;])(?:объясни|переведи|процитируй|перефразируй|инструкци[яию]|пример|промпт|скажи как|explain|translate|quote|example|tutorial|how to)(?=$|[\s,:;.!?])/iu.test(s))return null;
  const clause=/(?:^|[.;!?]\s*|(?:,\s*|\s+)(?:и(?: потом| затем)?|а затем|потом|затем|and(?: then)?|then)\s+|:\s*)(?:(?:ты|сам[аи]?|самостоятельно|лично|там|пожалуйста|please|yourself)\s+)*(?:(?:заведи|начни|веди|проведи|поддержи|продолжи|устро[йи]|завести|начать|вести|провести|зав[её]л[аи]?|начал[аи]?|пров[её]л[аи]?)\s+(?:(?:с (?:ним|ней|нею)|со? [\p{L}.-]+|коротк(?:ий|ую)|нов(?:ый|ую)|небольш(?:ой|ую)|сам[аи]?|самостоятельно|лично ты|там)\s+){0,4}(?:диалог|разговор|беседу|общение|чат)|(?:поговори|пообщайся|поговорить|пообщаться)\s+с\s+(?:ним|ней|[\p{L}.-]+)|(?:start|have|continue|hold|carry on)\s+(?:(?:a|an|the|short|brief|(?:two|three|four|five|six|seven|eight|nine|ten|\d+)[- ](?:turn|message)|new)\s+){0,4}(?:dialogue|dialog|conversation|chat)|chat\s+with\s+(?:it|him|her|[\p{L}.-]+))(?=$|[\s,.!?;])/iu;
  // Do not extract consent out of a story, text to translate, or other payload.
  const direct=/^(?:(?:открой(?:те)?|запусти(?:те)?|зайди в|перейди в|open|launch|в|in)\s+|(?:заведи|начни|веди|проведи|поддержи|продолжи|устро[йи]|поговори|пообщайся|start|have|continue|hold|carry on|chat)\s+)/iu;
  const appFirst=s.replace(/^(?:в (?:приложении )?|in (?:the app )?)([^,:]{2,28}?)[\s,:]+(?=(?:(?:там|сам[аи]?|самостоятельно|ты|лично ты)\s+)*(?:заведи|начни|продолжи|веди|проведи|поговори|пообщайся|start|have|continue|chat)\s+)/iu,(raw,name:string)=>target.test(name)?"":raw);
  if(!direct.test(s)||!clause.test(appFirst))return null;
  const counts=quantities(goal);
  if(counts.length)return {turns:counts.length===1?counts[0].turns:0};
  // Do not silently finish a multi-turn request at one if its quantity could
  // not be parsed. The UI can request a number rather than fake completion.
  if(new RegExp("(?:^|\\s)(?:в|на|из|for|in) [\\p{L}\\d -]{1,28} "+units+"(?=$|[\\s,.!?;-])","iu").test(s))return {turns:0};
  return {turns:1};
}

// Resumed sessions count only the *remaining* user-authorized exchange budget.
// Reject ambiguity, never modify quoted examples, and re-parse the new goal.
export function rewriteDialogueCount(goal:string,app:string,want:number):string|null{
  const prior=dialogueRequest(goal,app);
  if(!prior||prior.turns<=0||!Number.isInteger(want)||want<1||want>Math.min(prior.turns,100))return null;
  if(prior.turns===want)return goal;
  const counts=quantities(goal);
  if(counts.length!==1)return null;
  const [start,end]=counts[0].span;
  const updated=goal.slice(0,start)+String(want)+goal.slice(end);
  return dialogueRequest(updated,app)?.turns===want?updated:null;
}

// Navigation is already complete. The writer only needs the subject and
// conversational constraints. Including a launch command (especially on
// resume) can produce a capability disclaimer addressed to the phone owner.
export function conversationBrief(goal:string):string {
  const original=goal.replace(/\nПриложение: [^\n]+\. Продолжай с текущего состояния\.$/u,"").trim();
  const lead=original.match(/^(?:.*?\s)?(?:диалог|беседу|общение|разговор|чат|dialogue|conversation|chat|пообщайся с ним|поговори с ним)(?=$|[\s,.!?;:])/iu);
  if(!lead)return original.replace(/^(?:igseek action|\/phone)\s*:?\s*/iu,"");
  const context=original.slice(lead[0].length).trim();
  return (/[а-яё]/iu.test(original)?"Беседа":"Conversation")+(context?" "+context:"");
}

const handoff=/(?:igseek\s*action|специальн[а-яё]* возможност|(?:не (?:могу|умею|имею возможности)|нет доступа).{0,60}(?:откр|ввод|приложен|отправ|управля|телефон|диалог|экран)|(?:открыть|запустить|вести диалог|отправить).{0,60}не могу|(?:cannot|can't|can’t|unable to|no access to).{0,45}(?:open|app|send|device|screen|phone)|(?:откройте|запустите|перейдите в) (?:приложение|ассистент)|open the (?:app|assistant))/iu;
export function safeComposedText(value:unknown):value is string {
  return typeof value==="string" && value===value.trim() && value.length>0 && value.length<=140 && !handoff.test(value) &&
    !/[\p{C}\r\n]|\s{2,}/u.test(value) && !/(?:(?:https?|ftp|mailto|tel):|www\.|\b[\p{L}\d-]+\.(?:[\p{L}]{2,24})(?:\/|\b)|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)@[\w.]+|(?:\d[\s()+-]*){7}|\b(?:password|passcode|otp|api.?key|access.?token|private key|secret|bearer|cvv)\b|токен|ключ доступа|парол[а-я]*|одноразов[а-я]* код|пин[- ]код)/iu.test(value);
}
