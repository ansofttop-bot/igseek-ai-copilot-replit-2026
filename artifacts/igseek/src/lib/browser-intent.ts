// Route only unambiguous single browser commands without asking a language model.
// Complex work still uses the real browser tool loop; never infer a click or submission.
import { publicUrl } from "./browser-public-network";

type Message = {role:string;content:string};
export type DirectBrowserCommand = {action:"watch_long_start"|"watch_long_stop"|"watch_long_status"|"open"|"new_tab"|"list_tabs"|"switch_tab"|"close_tab"|"watch_start"|"watch_stop"|"watch_status"|"screenshot"|"scroll"|"reload"|"back"|"forward"|"close"|"status";url?:string;tab_id?:number;direction?:"up"|"down"|"left"|"right";pixels?:number};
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
  // Standalone instructions from the user only, never a site or model.
  if(assistant){
    const t=raw.replace(/[.!?]+$/,"").trim();
    if(/^(?:покажи (?:открытые )?вкладки(?: браузера)?|список вкладок|(?:show|list)(?: open)? tabs)$/iu.test(t))return {action:"list_tabs"};
    const select=/^(?:переключись на вкладку|перейди (?:на|во?) вкладку|открой вкладку|switch to tab|select tab)\s+#?(\d{1,5})$/iu.exec(t);
    if(select&&+select[1]>=1&&+select[1]<=10000)return {action:"switch_tab",tab_id:+select[1]};
    const close=/^(?:закрой вкладку|close tab)\s+#?(\d{1,5})$/iu.exec(t);
    if(close&&+close[1]>=1&&+close[1]<=10000)return {action:"close_tab",tab_id:+close[1]};
    const add=/^(?:открой (?:в новой вкладке|новую вкладку)|open (?:a )?new tab)\s+(?:с\s+)?(\S+)$/iu.exec(raw)??/^(?:открой|open)\s+(\S+)\s+(?:в новой вкладке|in (?:a )?new tab)$/iu.exec(raw);
    if(add){const target=address(add[1]);if(target)return {action:"new_tab",url:target};}
    const durable=/^(?:следи постоянно за|отслеживай постоянно|постоянно отслеживай|постоянный мониторинг|начни постоянный мониторинг|monitor continuously|monitor in background)\s+(https:\/\/[^\s]+)$/iu.exec(raw);
    if(durable){const target=address(durable[1]);if(target)return {action:"watch_long_start",url:target};}
    if(/^(?:статус постоянного мониторинга|статус фонового мониторинга|background monitor status)$/iu.test(t))return {action:"watch_long_status"};
    if(/^(?:останови постоянный мониторинг|останови фоновый мониторинг|stop background monitoring)$/iu.test(t))return {action:"watch_long_stop"};
    const watch=/^(?:отслеживай|следи за|начни мониторинг|мониторь|monitor|watch)\s+(https:\/\/[^\s]+)$/iu.exec(raw);
    if(watch){const target=address(watch[1]);if(target)return {action:"watch_start",url:target};}
    if(/^(?:статус мониторинга|что изменилось на странице|monitor(?:ing)? status|watch status)$/iu.test(t))return {action:"watch_status"};
    if(/^(?:останови мониторинг|отмени мониторинг|перестань следить|stop monitoring|stop watch)$/iu.test(t))return {action:"watch_stop"};
  }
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
      browser_watch_scheduler_unavailable:["Фоновый планировщик недоступен или ещё не подтвердил регулярные проверки. Новая задача не создана. Для короткой проверки в текущем сеансе напиши «следи за https://…».","The background scheduler is unavailable or has no verified recent ticks. No new job was created. For a short session watch use “monitor https://…”."],
      browser_watch_storage_unavailable:["Не удалось проверить хранилище фоновых задач. Статус не подтверждён.","The background job store could not be checked. Status unconfirmed."],
      browser_watch_long_busy:["У тебя уже есть фоновая проверка. Останови её в исходном диалоге, чтобы начать новую.","You already have a background watch. Stop it in its original dialog before starting another."],
      browser_watch_target:["Для мониторинга нужна публичная HTTPS-ссылка без параметров и фрагмента.","Use a public HTTPS document URL without query parameters or a fragment."],
      browser_watch_failed:["Страница не вернула доступный текстовый документ до 512 КиБ. Мониторинг не начался.","No accessible text document under 512 KiB was returned. Monitoring did not start."],
      browser_watch_busy:["В этом диалоге уже есть мониторинг. Сначала напиши «останови мониторинг».","This dialog already has a watch. Type “stop monitoring” first."],
      browser_tab_missing:["Вкладка недоступна. Напиши «покажи вкладки», чтобы получить актуальный список.","That tab is unavailable. Type “list tabs” for the current list."],
      browser_tab_limit:["Достигнут лимит вкладок твоей подписки. Закрой ненужную командой «закрой вкладку 2».","Your plan’s open-tab limit was reached. Close an unused one, for example “close tab 2”."],
      browser_last_tab:["Это последняя вкладка. Чтобы закрыть сеанс, напиши «закрой браузер».","This is the last tab. Type “close browser” to end the session."],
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
  if(action==="list_tabs"){
    const rows=Array.isArray(r.tabs)?r.tabs.slice(0,6):[];
    return rows.length?rows.map(t=>{
      const safe=(v:unknown)=>String(v||"").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>*_`\[\]#]/g," ").trim().slice(0,100);
      return String(Number(t.id))+ ". "+(safe(t.title)||safe(t.origin)||(ru?"Пустая вкладка":"Blank tab"))+(t.active?(ru?" (активна)":" (active)"):"");
    }).join("\n"):(ru?"Нет открытых вкладок.":"No open tabs.");
  }
  if(action==="close_tab")return ru?"Вкладка закрыта.":"Tab closed.";
  if(action.startsWith("watch_")){
    const w=r.watch as {state?:string;checks?:number;changes?:number;errors?:number}|undefined;
    if(!w||w.state==="none")return action.startsWith("watch_long_")?(ru?"В этом диалоге нет фонового мониторинга.":"No background watch in this dialog."):(ru?"В этом сеансе нет мониторинга.":"No watch in this session.");
    if(action==="watch_long_start")return ru?"Ссылка поставлена на фоновую проверку раз в 15 минут на 24 часа, даже после закрытия браузера. Первая проверка ещё не выполнена. Для результата: «статус постоянного мониторинга». Для отмены: «останови постоянный мониторинг».":"Queued a background check every 15 minutes for 24 hours, independent of the browser session. First check pending. Type “background monitor status” or “stop background monitoring”.";
    const details=ru?`Проверок: ${w.checks??0}, изменений документа: ${w.changes??0}, ошибок: ${w.errors??0}.`:`Successful checks: ${w.checks??0}; document changes: ${w.changes??0}; errors: ${w.errors??0}.`;
    if(action==="watch_start")return ru?"Первая проверка прошла. Проверяю публичный документ каждую минуту до 10 минут, пока жив сеанс. Результат: «статус мониторинга». Отмена: «останови мониторинг».":"First check succeeded. Checking the public document every minute for up to 10 minutes while this session lasts. Type “monitor status” or “stop monitoring”.";
    const labels:Record<string,[string,string]>={paused:["Нет свежих подтверждений работы планировщика.","No recent scheduler heartbeat."],running:["Мониторинг идёт.","Monitoring is active."],stopped:["Мониторинг остановлен.","Monitoring stopped."],complete:["Мониторинг завершён.","Monitoring complete."],failed:["Мониторинг завершён с ошибкой.","Monitoring ended with an error."]};
    return (labels[w.state||""]??["Статус неизвестен.","Unknown status."])[ru?0:1]+" "+details;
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
