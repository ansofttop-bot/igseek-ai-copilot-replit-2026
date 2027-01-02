import { deviceRequest, hasDeviceBridge } from "./device.ts";
import { phoneAppCandidate, phoneFrame, phoneOnly, phoneProposal, type PhoneFrame, type PhoneProposal } from "./phone-apps.ts";
import { PhonePlanError, phonePlanError, readActionBudget, type ActionBudget } from "./phone-action-budget.ts";

import { bounded } from "./isolated-text-http.ts";
import { readForecast, type Forecast } from "./phone-agenda.ts";
import { PhoneRun, controlKind, type PhoneTrace } from "./phone-run.ts";

type PhoneTurn = {
  goal: string; en: boolean; signal: AbortSignal;
  current: () => boolean;
  status: (text: string) => void;
  budget?: (value: ActionBudget | undefined) => void;
  targetApp?: (label: string) => void;
  onNativeEnd?: (status: string) => void;
  dispatching?: (kind:"dialogue"|"external") => void;
  plan: (screen: PhoneFrame, signal: AbortSignal, trace:PhoneTrace, refresh:boolean) => Promise<Response>;
};

// Only query the native launcher for a concrete task. No list is returned to the model.
export async function resolvePhoneAppIntent(goal: string): Promise<boolean> {
  if (!hasDeviceBridge() || !phoneAppCandidate(goal)) return false;
  const reply = await deviceRequest("phoneResolve", {goal}).result;
  return reply.status === "matched";
}

// The long-lived request belongs to one WebView document. Native UI is the only source of
// approved screen frames. A model proposal never counts as an execution receipt.
export async function runPhoneTurn({goal, en, signal, current, status, budget, targetApp, onNativeEnd, dispatching, plan}: PhoneTurn): Promise<string> {
  if (!hasDeviceBridge()) return phoneOnly(en);
  const say = (ru: string, english: string) => en ? english : ru;
  if (goal.length > 1600) throw Error(say("Сократите запрос до 1600 символов.", "Shorten your request to 1,600 characters."));
  signal.throwIfAborted();
  const session = crypto.randomUUID();
  const run = new PhoneRun(goal);
  const requests = new AbortController();
  const stop = () => {
    requests.abort();
    deviceRequest("phoneStop", {session});
  };
  const failed = say("Не удалось получить безопасный шаг. Сеанс закрыт.", "Could not get a valid step. Session closed.");
  let failure: Error | undefined;
  let pendingFrames = 0;
  let stepSent = false;
  let waitingForPlan = false;
  let ended = false;
  let chain: Promise<void> = Promise.resolve();
  const seenFrames = new Set<string>();
  const recordTarget = (app: unknown) => {
    if (typeof app === "string" && app.length <= 60 && app.trim() &&
        !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(app) && current())
      targetApp?.(app);
  };
  const check = () => {
    requests.signal.throwIfAborted();
    if (!current() || (ended && !stepSent)) throw Error("Session changed");
  };
  async function onScreen(packet: string) {
    check();
    const screen = phoneFrame(JSON.parse(packet));
    if (!screen || seenFrames.has(screen.frame) || seenFrames.size >= 1000) throw Error("Invalid screen");
    seenFrames.add(screen.frame);
    waitingForPlan = true;
    const trace=run.observe(screen);
    recordTarget(screen.app);
    status(screen.progress?.awaiting==="echo" || screen.progress?.awaiting==="reply"
      ? say("Жду подтверждения и ответа приложения…","Waiting for delivery and the app’s reply…")
      : say("Анализирую выбранный экран…", "Reviewing the selected screen…"));
    // Only planning (including the body read) is retryable. A timeout after
    // phoneStep is an uncertain native outcome and must never replay the step.
    const started=Date.now();
    let proposal:PhoneProposal|null=null;
    let snapshot:ActionBudget|undefined;
    let refresh=false;
    let forecast:Forecast|undefined;
    for(let attempt=0;attempt<2;attempt++){
      const request=new AbortController();
      const cancel=()=>request.abort();
      requests.signal.addEventListener("abort",cancel,{once:true});
      const timer=setTimeout(cancel,42_000);
      try {
        const response:Response=await bounded(plan(screen,request.signal,trace,refresh),request.signal);
        check();
        if(response.ok){
          snapshot=readActionBudget(response.headers);
          forecast=readForecast(response.headers);
          const data=await bounded(response.json().catch(()=>null),request.signal);
          proposal=phoneProposal(data,screen,goal);
          if(!proposal)throw new PhonePlanError("unavailable",failed);
          break;
        }
        const retryAfter=Number(response.headers.get("retry-after")??0);
        const conflict=response.status===409 && retryAfter>=0 && retryAfter<=5;
        refresh=response.status===401;
        const error=await bounded(phonePlanError(response,en),request.signal);
        if(attempt || (!refresh && !conflict &&
          !(Date.now()-started<6000 && response.status===502 && error.notice==="unavailable" &&
              !response.headers.has("x-igseek-action-tier")))) throw error;
        status(say("Повторяю анализ экрана…","Retrying screen analysis…"));
        if(conflict) await bounded(new Promise<void>(resolve=>setTimeout(resolve,Math.max(250,retryAfter*1000))),request.signal);
      } catch(err) {
        check();
        if(err instanceof PhonePlanError)throw err;
        if(request.signal.aborted)throw new PhonePlanError("timeout",
          say("Истекло время ожидания сервиса. Шаг в Android не отправлен.","The service timed out. No step was sent to Android."));
        if(attempt || Date.now()-started>8000)throw new PhonePlanError("connection",
          say("Связь с сервисом прервалась. Шаг в Android не отправлен.","Connection interrupted. No step was sent to Android."));
        status(say("Восстанавливаю соединение…","Recovering connection…"));
      } finally {
        clearTimeout(timer);
        requests.signal.removeEventListener("abort",cancel);
      }
      check();
    }
    check();
    if (!proposal) throw Error(failed);
    run.sentStep(screen,proposal,forecast);
    if(proposal.op==="tap"||proposal.op==="gesture"){
      if(screen.progress?.sendId===proposal.id)dispatching?.("dialogue");
      else if(controlKind(screen.rows[proposal.id].label)==="submit")dispatching?.("external");
    }
    if (snapshot) budget?.(snapshot);
    waitingForPlan = false;
    stepSent = true;
    const ack = await deviceRequest("phoneStep", {session, frame: screen.frame, proposal,
      ...(snapshot ? {quota:snapshot} : {})},undefined,requests.signal).result;
    check();
    if (ack.status !== "ok") throw new PhonePlanError("unavailable",ack.status==="timeout" ?
      say("Не пришло подтверждение Android. Шаг мог выполниться, я его не повторял.","Android did not confirm the step. It may have run. I did not retry it.") :
      say("Android отклонил шаг на текущем экране. Повторной отправки не было.","Android rejected this step. It was not repeated."));
    stepSent = false;
    if (!ended) status(say("Android принял шаг. Проверяю результат…", "Android received the step. Checking the result…"));
  }

  check();
  signal.addEventListener("abort", stop, {once:true});
  try {
    status(say("Определяю приложение на телефоне…", "Locating the app on your phone…"));
    const fail = (err: unknown) => {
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
    };
    const reply = await deviceRequest("phoneStart", {session, goal, protocol:2, visual:1}, packet => {
      if (ended || requests.signal.aborted) return;
      // Android may observe the next screen before the previous step acknowledgment
      // reaches WebView. Buffer one frame only once a native step has been sent;
      // never plan concurrently or accept an unsolicited second frame.
      if (pendingFrames >= 2 || (pendingFrames > 0 && !stepSent)) {
        fail(Error("Unexpected screen"));
        return;
      }
      pendingFrames++;
      chain = chain.then(() => onScreen(packet)).catch(fail).finally(() => { pendingFrames--; });
    }, requests.signal).result;
    ended = true;
    if (waitingForPlan) {
      // A native stop/timeout while the server is still planning must not wait
      // for a stalled fetch, nor accept an unsolicited success as a receipt.
      requests.abort();
      if (reply.status === "answer" || reply.status === "completed") failure ??= Error(failed);
    } else if (["answer","completed","incomplete"].includes(reply.status)) await chain;
    else requests.abort();
    signal.throwIfAborted();
    if (!current()) throw Error(failed);
    if (failure) throw failure;
    onNativeEnd?.(reply.status);
    switch (reply.status) {
      case "unsupported": return say("Обновите Android-приложение IGseek AI.", "Update the IGseek AI Android app.");
      case "setup": return say("Включите «IGseek Action» в специальных возможностях Android и повторите запрос.", "Enable IGseek Action in Android Accessibility and ask again.");
      case "opened": recordTarget(reply.text); return say("Команда на открытие отправлена", "Launch requested") + " · " + (reply.text ?? "");
      case "interrupted": return say("Приложение сменилось. Работа остановлена. Можно продолжить из этого диалога.", "The foreground app changed. The run stopped. You can resume from this conversation.");
      case "cancelled": return say("Управление телефоном остановлено.", "Phone session stopped.");
      case "completed": return say("Сеанс завершён. Android принял действий", "Session ended. Actions accepted by Android") + " · " + reply.text;
      case "incomplete": return say("Задача выполнена не полностью.", "The task was not fully completed.") +
        (reply.text && reply.text.length <= 2000 ? " " + reply.text : "");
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
