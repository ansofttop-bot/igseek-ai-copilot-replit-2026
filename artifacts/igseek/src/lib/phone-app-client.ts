import { deviceRequest, hasDeviceBridge } from "./device.ts";
import { phoneFrame, phoneOnly, phoneProposal, type PhoneFrame } from "./phone-apps.ts";

type PhoneTurn = {
  goal: string; en: boolean; signal: AbortSignal;
  current: () => boolean;
  status: (text: string) => void;
  plan: (screen: PhoneFrame, signal: AbortSignal) => Promise<unknown>;
};

// The long-lived request belongs to one WebView document. Native UI is the only source of
// approved screen frames. A model proposal never counts as an execution receipt.
export async function runPhoneTurn({goal, en, signal, current, status, plan}: PhoneTurn): Promise<string> {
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
  let failure = false;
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
    const proposal = phoneProposal(await plan(screen, requests.signal), screen, goal);
    check();
    if (!proposal) throw Error("Invalid step");
    const ack = await deviceRequest("phoneStep", {session, frame: screen.frame, proposal}).result;
    check();
    if (ack.status !== "ok") throw Error("Step rejected");
    waiting = false;
    status(say("Проверьте ответ на панели IGseek.", "Review the result in the IGseek panel."));
  }

  check();
  signal.addEventListener("abort", stop, {once:true});
  try {
    status(say("Выберите приложение на телефоне.", "Choose an app on your phone."));
    const reply = await deviceRequest("phoneStart", {session, goal}, packet => {
      void onScreen(packet).catch(() => {
        if (!requests.signal.aborted) { failure = true; stop(); }
      });
    }).result;
    signal.throwIfAborted();
    if (failure || !current()) throw Error(failed);
    switch (reply.status) {
      case "unsupported": return say("Обновите Android-приложение IGseek AI.", "Update the IGseek AI Android app.");
      case "setup": return say("Включите «IGseek · Приложения телефона» в специальных возможностях Android и повторите запрос.", "Enable IGseek phone apps in Android Accessibility and ask again.");
      case "opened": return say("Команда на открытие отправлена", "Launch requested") + " · " + (reply.text ?? "");
      case "cancelled": return say("Управление телефоном остановлено.", "Phone session stopped.");
      case "completed": return say("Сеанс завершён. Android принял действий", "Session ended. Actions accepted by Android") + " · " + reply.text;
      case "answer": if (reply.text && reply.text.length <= 2000) return reply.text;
        throw Error(failed);
      case "timeout": stop(); return say("Время сеанса истекло.", "The phone session expired.");
      case "busy": return say("Разблокируйте IGseek и завершите предыдущий сеанс.", "Unlock IGseek and finish the previous session.");
      case "unavailable": return say("Нет доступных приложений для запуска.", "No apps are available to launch.");
      default: throw Error(failed);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    requests.abort();
  }
}
