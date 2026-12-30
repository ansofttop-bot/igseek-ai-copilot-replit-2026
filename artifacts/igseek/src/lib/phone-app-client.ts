import { deviceRequest, hasDeviceBridge } from "./device.ts";
import { phoneAppCandidate, phoneFrame, phoneOnly, phoneProposal, type PhoneFrame } from "./phone-apps.ts";
import { PhonePlanError, phonePlanError, readActionBudget, type ActionBudget } from "./phone-action-budget.ts";

type PhoneTurn = {
  goal: string; en: boolean; signal: AbortSignal;
  current: () => boolean;
  status: (text: string) => void;
  budget?: (value: ActionBudget | undefined) => void;
  plan: (screen: PhoneFrame, signal: AbortSignal) => Promise<Response>;
};

// Only query the native launcher for a concrete task. No list is returned to the model.
export async function resolvePhoneAppIntent(goal: string): Promise<boolean> {
  if (!hasDeviceBridge() || !phoneAppCandidate(goal)) return false;
  const reply = await deviceRequest("phoneResolve", {goal}).result;
  return reply.status === "matched";
}

// The long-lived request belongs to one WebView document. Native UI is the only source of
// approved screen frames. A model proposal never counts as an execution receipt.
export async function runPhoneTurn({goal, en, signal, current, status, budget, plan}: PhoneTurn): Promise<string> {
  if (!hasDeviceBridge()) return phoneOnly(en);
  const say = (ru: string, english: string) => en ? english : ru;
  if (goal.length > 1600) throw Error(say("Сократите запрос до 1600 символов.", "Shorten your request to 1,600 characters."));
  signal.throwIfAborted();
  const session = crypto.randomUUID();
  const requests = new AbortController();
  const stop = () => {
    requests.abort();
    deviceRequest("phoneStop", {session});
  };
  const failed = say("Не удалось получить безопасный шаг. Сеанс закрыт.", "Could not get a valid step. Session closed.");
  let failure: Error | undefined;
  let waiting = false;
  let lastFrame = "";
  const check = () => {
    requests.signal.throwIfAborted();
    if (!current()) throw Error("Session changed");
  };
  async function onScreen(packet: string) {
    check();
    const screen = phoneFrame(JSON.parse(packet));
    if (waiting || !screen || lastFrame === screen.frame) throw Error("Invalid screen");
    waiting = true;
    lastFrame = screen.frame;
    status(say("Анализирую выбранный экран…", "Reviewing the selected screen…"));
    // A planning retry cannot execute a native step. Retry only quick transport
    // failures or a short concurrent-lease conflict, then validate one receipt.
    const started = Date.now();
    let response:Response|undefined;
    for(let attempt=0;attempt<2;attempt++){
      try { response=await plan(screen,requests.signal); }
      catch(err) {
        check();
        if(attempt!==0 || Date.now()-started>6000)throw err;
        status(say("Восстанавливаю соединение…","Recovering connection…"));
        continue;
      }
      check();
      if(response.ok || attempt || Date.now()-started>6000)break;
      const code=await response.clone().json().catch(()=>null);
      const retryAfter=Number(response.headers.get("retry-after")??0);
      if(!((response.status===409&&retryAfter<=2)||(response.status===502&&!code?.code)))break;
      status(say("Повторяю анализ экрана…","Retrying screen analysis…"));
      if(retryAfter>0)await new Promise<void>(resolve=>{
        const stop=()=>{clearTimeout(timer);resolve();};
        const timer=setTimeout(()=>{requests.signal.removeEventListener("abort",stop);resolve();},Math.min(retryAfter*1000,2000));
        requests.signal.addEventListener("abort",stop,{once:true});
      });
      check();
    }
    if(!response)throw Error(failed);
    check();
    if (!response.ok) throw await phonePlanError(response, en);
    const snapshot = readActionBudget(response.headers);
    const proposal = phoneProposal(await response.json(), screen, goal);
    check();
    if (!proposal) throw Error("Invalid step");
    if (snapshot) budget?.(snapshot);
    const ack = await deviceRequest("phoneStep", {session, frame: screen.frame, proposal,
      ...(snapshot ? {quota:snapshot} : {})}).result;
    check();
    if (ack.status !== "ok") throw Error("Step rejected");
    waiting = false;
    status(say("Android принял шаг. Проверяю результат…", "Android received the step. Checking the result…"));
  }

  check();
  signal.addEventListener("abort", stop, {once:true});
  try {
    status(say("Определяю приложение на телефоне…", "Locating the app on your phone…"));
    const reply = await deviceRequest("phoneStart", {session, goal}, packet => {
      void onScreen(packet).catch(err => {
        if (requests.signal.aborted) return;
        failure = err instanceof PhonePlanError ? err : Error(failed);
        if (err instanceof PhonePlanError && current()) {
          budget?.(undefined);
          status(err.message);
        }
        requests.abort();
        // New APKs show this allowlisted notice on the native panel before returning.
        // Old APKs still close the session and show the same outcome in the Assistant.
        deviceRequest("phoneStop", {session, ...(err instanceof PhonePlanError ? {notice:err.notice} : {})});
      });
    }).result;
    signal.throwIfAborted();
    if (!current()) throw Error(failed);
    if (failure) throw failure;
    switch (reply.status) {
      case "unsupported": return say("Обновите Android-приложение IGseek AI.", "Update the IGseek AI Android app.");
      case "setup": return say("Включите «IGseek Action» в специальных возможностях Android и повторите запрос.", "Enable IGseek Action in Android Accessibility and ask again.");
      case "opened": return say("Команда на открытие отправлена", "Launch requested") + " · " + (reply.text ?? "");
      case "cancelled": return say("Управление телефоном остановлено.", "Phone session stopped.");
      case "completed": return say("Сеанс завершён. Android принял действий", "Session ended. Actions accepted by Android") + " · " + reply.text;
      case "answer": if (reply.text && reply.text.length <= 2000) return reply.text;
        throw Error(failed);
      case "timeout": stop(); return say("Время сеанса истекло.", "The phone session expired.");
      case "busy": return say("Разблокируйте IGseek и завершите предыдущий сеанс.", "Unlock IGseek and finish the previous session.");
      case "protected": return say("Приложение или экран недоступны для автоматического анализа Android.", "Android does not expose this app or screen for automatic inspection.");
      case "unavailable": return say("Нет доступных приложений для запуска.", "No apps are available to launch.");
      default: throw Error(failed);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    requests.abort();
  }
}
