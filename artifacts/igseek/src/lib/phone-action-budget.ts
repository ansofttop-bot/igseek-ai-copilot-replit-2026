// Display-only snapshots from the metered Action endpoint. Never authorize a model call
// or reconstruct remaining time from a device clock, subscription screen or local storage.
export type ActionBudget = { tier: "ultra" } | {
  tier: "free" | "pro"; limitSeconds: number; remainingSeconds: number; resetAt: string;
};

const wholeSeconds = (value: string | null) =>
  value !== null && /^\d{1,8}$/.test(value) ? Number(value) : NaN;

export function readActionBudget(headers: Headers): ActionBudget | undefined {
  const tier = headers.get("x-igseek-action-tier");
  if (tier === "ultra") return { tier };
  if (tier !== "free" && tier !== "pro") return;
  const limitSeconds = wholeSeconds(headers.get("x-igseek-action-limit-seconds"));
  const remainingSeconds = wholeSeconds(headers.get("x-igseek-action-remaining-seconds"));
  const resetAt = headers.get("x-igseek-action-reset-at") ?? "";
  if (!(limitSeconds > 0 && remainingSeconds >= 0 && remainingSeconds <= limitSeconds) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(resetAt) || !Number.isFinite(Date.parse(resetAt))) return;
  return { tier, limitSeconds, remainingSeconds, resetAt };
}

export function actionBudgetText(budget: ActionBudget, en: boolean): string {
  if (budget.tier === "ultra") return en ? "Ultra · no daily time limit" : "Ultra · без суточного лимита";
  const seconds = budget.remainingSeconds;
  const min = Math.floor(seconds / 60), sec = seconds % 60;
  const amount = min >= 60 ? Math.floor(min / 60) + (en ? "h " : " ч ") + min % 60 + (en ? "m" : " мин")
    : (min ? min + (en ? "m " : " мин ") : "") + sec + (en ? "s" : " с");
  const plan = budget.tier === "pro" ? "Pro" : "Free";
  return plan + " · " + (en ? amount + " left today" : "осталось " + amount + " на сегодня");
}

export class PhonePlanError extends Error {
  notice: "daily" | "unavailable" | "auth" | "timeout" | "connection" | "provider";
  constructor(notice: PhonePlanError["notice"], message: string) {
    super(message);
    this.notice = notice;
  }
}

// A provider 429 is NOT a personal daily limit. Never show raw API/provider text to the
// user, let alone forward it to an Android accessibility panel.
export async function phonePlanError(response: Response, en: boolean): Promise<PhonePlanError> {
  const code: unknown = (await response.json().catch(() => null))?.code;
  if (response.status === 429 && code === "action_daily_quota_exhausted") {
    return new PhonePlanError("daily", en
      ? "Your daily IGseek Action time is used up. It resets at 00:00 UTC. No new step was sent to Android."
      : "Время IGseek Action на сегодня закончилось. Лимит обновится в 00:00 UTC. Новый шаг в Android не отправлен.");
  }
  let message: string;
  if (response.status === 503 && code === "action_quota_unavailable") message = en
    ? "IGseek Action couldn’t check your remaining time. Try again later."
    : "IGseek Action не удалось проверить остаток времени. Попробуйте позже.";
  else if (response.status === 429) message = en
    ? "The model is busy. Try again shortly." : "Модель сейчас перегружена. Попробуйте чуть позже.";
  else if(response.status===400) message=en
    ? "IGseek couldn't validate the task or this Android screen. No step was sent."
    : "Не удалось проверить запрос или данные экрана Android. Шаг не отправлен.";
  else if(response.status===403) message=en
    ? "Check access to this Assistant conversation and selected model."
    : "Проверьте доступ к этому диалогу Ассистента и выбранной модели.";
  else if(code==="action_provider_unavailable" || (response.status===503 && !code)) message=en
    ? "The model service is unavailable. No new Android action was sent."
    : "Сервис модели недоступен. Новый шаг в Android не отправлен.";
  else if(code==="action_invalid_step")message=en
    ? "The model returned invalid screen steps twice. No unverified step was executed."
    : "Модель дважды вернула неверный шаг для этого экрана. Непроверенное действие не выполнено.";
  else if(code==="action_step_timeout" || response.status===504)message=en
    ? "The screen model timed out. No unverified step was executed."
    : "Модель не успела проанализировать экран. Непроверенный шаг не выполнен.";
  else if(response.status===409)message=en
    ? "The previous analysis is still finishing. Try again shortly."
    : "Предыдущий анализ ещё завершается. Повторите запрос чуть позже.";
  else if (response.status === 401) message = en
    ? "Sign in again to use IGseek Action." : "Войдите снова, чтобы пользоваться IGseek Action.";
  else message = en ? "IGseek Action couldn’t analyze this screen. No new step was sent to Android."
    : "IGseek Action не удалось проанализировать экран. Новый шаг в Android не отправлен.";
  return new PhonePlanError(response.status===401?"auth":response.status===504?"timeout":
    code==="action_provider_unavailable"?"provider":"unavailable", message);
}
