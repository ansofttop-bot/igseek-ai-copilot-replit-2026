// Route only unambiguous single browser commands without asking a language model.
// Complex work still uses the real browser tool loop; never infer a click or submission.
import { publicUrl } from "./browser-public-network";

type Message = {role:string;content:string};
export type DirectBrowserCommand = {action:"open"|"screenshot"|"scroll"|"reload"|"back"|"forward"|"close"|"status";url?:string;direction?:"up"|"down"|"left"|"right";pixels?:number};
const host = /^(?:https?:\/\/[^\s]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?:[/?#][^\s]*)?)$/i;
function address(text:string) {
  const value=text.trim().replace(/^<|>$/g,"");
  if(!host.test(value))return;
  try {return publicUrl(/^https?:\/\//i.test(value)?value:"https://"+value).href;} catch {return;}
}
function explicitOpen(text:string) {
  const raw=text.trim();
  if (/^(?:открой(?:те)?|зайди на|open|visit)\s+(?:google|гугл)(?:\s*\.)?$/i.test(raw)) return "https://www.google.com/";
  const explicit=/^(?:(?:пожалуйста,?\s*)?(?:открой(?:те)?|зайди\s+на|перейди\s+на|open|visit|browse\s+to)\s+(?:(?:сайт|страницу|website|site|page)\s+)?)/i;
  if(explicit.test(raw)) return address(raw.replace(explicit,""));
  // Avoid interpreting standalone filenames like main.py or avatar.png as sites.
  if (/^(?:https?:\/\/|www\.)/i.test(raw) || /\.(?:com|org|net|edu|gov|info|dev|app|ai|io|ru|de|uk|fr|eu|me|co|site|online|xyz|biz|tech|cloud|store)(?:[/?#]|$)/i.test(raw)) return address(raw);
  return undefined;
}
export function directBrowserCommand(text:string, history:Message[], assistant:boolean):DirectBrowserCommand|undefined {
  const raw=text.trim(), url=explicitOpen(raw);
  if(url)return {action:"open",url};
  // This is a standalone instruction, not a question about how screenshots work.
  const normalized=raw.toLowerCase().replace(/[.!?]+$/,"").trim();
  if(normalized.length>120 || /^(?:не\s|не надо|как\s|что\s|почему\s|how\s|don['’]t\s)/i.test(normalized))return;
  if(/^(?:статус браузера|состояние браузера|браузер открыт|browser status|is (?:the )?browser (?:open|active))$/.test(normalized)) return {action:"status"};
  const previous=history.slice(0,-1).slice(-12);
  const related=previous.some(m=>m.role==="user"?!!explicitOpen(m.content)||/браузер|скриншот|browser|screenshot/i.test(m.content):/браузер|browser|открыт[ао]?\s*(\(|:|https?:)|сесси[яию].{0,15}браузер/i.test(m.content));
  if(!related && !/браузер|browser/i.test(normalized) && !(assistant&&/^(?:скриншот|сделай скрин(?:шот)?|screenshot|take screenshot)$/i.test(normalized)))return;
  if(/^(?:ну|давай|ещ[её] раз|again|go ahead)$/i.test(normalized)){
    const last=previous.filter(m=>m.role==="user").at(-1)?.content||"";
    if(/(?:скрин(?:шот)?|снимок|превью|screenshot|preview)/i.test(last) && last.length<=100) return {action:"screenshot"};
  }
  if(/^(?:(?:пожалуйста,?\s*)?(?:покажи|сделай|сними|пришли|дай|обнови|повтори|show|take|capture|send|refresh)\s+)?(?:свежий\s+|новый\s+|fresh\s+|new\s+)?(?:скрин(?:шот)?|снимок(?:\s+экрана)?|превью|предпросмотр|screenshot|preview)(?:\s+(?:браузера|страницы|сайта|browser|page|ещ[её]\s+раз|again|заново))*$/i.test(normalized))return {action:"screenshot"};
  if(/^(?:обнови|перезагрузи|reload|refresh)(?:\s+(?:страницу|сайт|браузер|page|browser))?$/i.test(normalized))return {action:"reload"};
  if(/^(?:закрой(?:те)?\s+браузер|close\s+(?:the\s+)?browser)$/i.test(normalized))return {action:"close"};
  if(/^(?:назад|вернись назад|back|go back)$/i.test(normalized))return {action:"back"};
  if(/^(?:впер[её]д|forward|go forward)$/i.test(normalized))return {action:"forward"};
  const scroll=/^(?:прокрути|пролистай|листай|скролль|scroll)\s+(?:страницу\s+|page\s+)?(вниз|вверх|влево|вправо|up|down|left|right)(?:\s+(?:на\s+)?(\d{1,4})\s*(?:px|пиксел(?:ей|я)?|pixels?)?)?$/i.exec(normalized);
  if(scroll){const direction=({вниз:"down",вверх:"up",влево:"left",вправо:"right"} as const)[scroll[1] as "вниз"] ?? scroll[1] as "up"|"down"|"left"|"right";
    return {action:"scroll",direction,pixels:Math.max(100,Math.min(1800,Number(scroll[2])||500))};}
  return;
}
export function lastExplicitBrowserUrl(history:Message[]) {
  // Only previously user-supplied public addresses; never use URL claims in model prose.
  for(const m of history.slice(0,-1).reverse())if(m.role==="user"){const url=explicitOpen(m.content);if(url)return url;}
  return undefined;
}
export function browserIntent(text:string, history:Message[], assistant:boolean, strict=false) {
  if(directBrowserCommand(text,history,assistant))return true;
  if (/^(?:как\s|что\s|почему\s|для чего\s|how\s|what\s|why\s|не\s|don['’]t\s)/i.test(text.trim())) return false;
  const priorBrowser = history.slice(0,-1).slice(-12).some(m=>m.role==="user"?!!explicitOpen(m.content)||/браузер|скриншот|browser|screenshot/i.test(m.content):/браузер|browser|страница открыта|page opened/i.test(m.content));
  if(priorBrowser && /^(?:пожалуйста,?\s*)?(?:нажми|кликни|выбери|введи|напечатай|заполни|отправь форму|прокрути|пролистай|листай|перейди|обнови|сделай скрин|покажи превью|click|tap|type|fill|scroll|press|select|reload|show preview)/i.test(text.trim()))return true;
  if(strict && /https?:\/\/|\bwww\./i.test(text) && /^(?:пожалуйста,?\s*)?(?:открой|зайди|перейди|посмотри|проверь|изучи|прочитай|open|visit|browse|inspect|read|check)\s/i.test(text))return true;
  if(!strict && /https?:\/\/[^\s]+|\bwww\.[a-z0-9.-]+/i.test(text))return true;
  return /(?:открой\s+(?:сайт|страниц|ссылк|веб|браузер)|зайди\s+на\s+|перейди\s+(?:по\s+ссылк|на\s+сайт|на\s+страниц)|посмотри\s+(?:сайт|страниц|по\s+ссылк)|проверь\s+(?:сайт|страниц|ссылк)|спарси|скачай\s+(?:файл\s+)?с\s+(?:сайт|ссылк|url)|браузер\s+агент|в\s+браузере|кликни\s+по|заполни\s+форм|open\s+(?:url|site|website|page|link)|browse\s+to|visit\s+(?:site|url|page)|scrape\b|fetch\s+page|agent\s+browser)/i.test(text);
}
export function browserReceiptText(action:string, r:Record<string,unknown>, ru:boolean, reopened=false):string {
  const err=String(r.code||"");
  if(r.ok!==true){
    const map:Record<string,[string,string]>={
      browser_download_limit:["Файл больше 8 МиБ. Выбери файл поменьше.","The file exceeds the 8 MiB download limit."],
      browser_download_http:["Сайт не отдал файл. Проверь прямую ссылку.","The site did not return the file. Check the direct URL."],
      browser_download_failed:["Не удалось сохранить файл. Проверь ссылку и имя файла.","Could not save the file. Check the URL and filename."],
      browser_effect_unconfirmed:["Действие могло сработать, но результат не подтверждён. Сначала проверь состояние страницы, не повторяя действие.","The action may have taken effect, but its result is unconfirmed. Check the page before trying it again."],
      browser_download_not_delivered:["Файл скачан внутри браузера, но его перенос в рабочую папку не подтверждён. Вложения для отправки пока нет.","The browser downloaded the file, but delivery to the workspace was not confirmed. There is no verified attachment to send."],
      browser_replay_blocked:["Повтор не отправлен: результат предыдущего действия не подтверждён. Можно проверить страницу без повторной отправки.","No further change was sent: the earlier result was not confirmed. Inspect the page without resending the action."],
      browser_expired:["Сеанс браузера завершился. Чтобы начать новый, укажи адрес сайта.","The browser session expired. Give a site address to start a new session."],
      browser_no_session:["Сессия истекла или ещё не открыта. Укажи адрес сайта, чтобы открыть браузер заново.","The session expired or was not opened. Provide a site URL to reopen it."],
      browser_manual_control:["Сейчас браузером управляешь ты. Верни управление ассистенту, чтобы продолжить.","You have control of the browser. Return control to the assistant to continue."],
      browser_busy:["Браузер ещё запускается или занят. Повтори действие через несколько секунд.","The browser is starting or busy. Retry in a few seconds."],
      browser_auth_required:["Для браузера нужно войти в аккаунт и открыть чат.","Sign in and open a chat to use the browser."],
      browser_unavailable:["Не удалось запустить браузер. Возможно, исчерпан лимит бесплатной среды.","The browser could not start. The free runtime limit may have been reached."],
      browser_blocked_url:["Этот адрес недоступен: браузер поддерживает только публичные HTTP(S) сайты.","This address is blocked: only public HTTP(S) sites are supported."],
      browser_cancelled:["Действие прервано или не успело завершиться.","The action was cancelled or timed out."],
    };
    return (map[err]??["Браузер не смог выполнить действие. Попробуй обновить страницу или открыть сайт заново.","The browser could not complete the action. Try refreshing or reopening the site."])[ru?0:1];
  }
  if(action==="close")return ru?"Браузер закрыт.":"Browser closed.";
  if(action==="status" && r.reason==="expired")return ru?"Срок сеанса браузера истёк.":"The browser session expired.";
  if(action==="status")return r.active?(ru?"Браузер открыт.":"Browser is open."):(ru?"Браузер не открыт.":"Browser is not open.");
  const title=typeof r.title==="string"?r.title.replace(/[\u0000-\u001f]/g," ").replace(/[<>*_`\[\]#]/g,"").slice(0,120):"";
  const shown=r.previewShown===true;
  if(action==="screenshot"&&!shown)return ru?"Страница доступна, но снимок получить не удалось.":"The page is reachable, but the screenshot could not be captured.";
  const prefix=reopened?(ru?"Предыдущая сессия истекла; я заново открыл исходный адрес. ":"The earlier session expired; I reopened the original address. "):"";
  const done=action==="open"?(ru?"Страница открыта.":"Page opened."):action==="screenshot"?(ru?"Свежий снимок страницы готов.":"Fresh screenshot ready."):action==="scroll"?(ru?"Прокрутка выполнена.":"Scroll completed."):(ru?"Действие выполнено.":"Action completed.");
  return prefix+done+(title?" "+title+".":"")+(shown&&action!=="screenshot"?(ru?" Превью ниже.":" Preview below."):"");
}
