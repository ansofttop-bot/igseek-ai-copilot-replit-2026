import { auth } from "./firebase";
import { getStoredSubscriptionProof } from "./subscription-client";
import { clearWorkspaceAccessToken, getWorkspaceAccessToken } from "./google-workspace-auth";

export type AssistantAction =
  | "status"
  | "briefing"
  | "inbox"
  | "draft"
  | "plan"
  | "savePlan"
  | "execute"
  | "settings"
  | "connect"
  | "disconnect"
  | "push";

export async function assistantRequest<T>(
  action: AssistantAction,
  data: Record<string, unknown> = {},
): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error("Войдите в аккаунт IGseek.");

  const headers: Record<string, string> = {
    "content-type": "application/json",
    Authorization: `Bearer ${await user.getIdToken()}`,
  };
  const proof = getStoredSubscriptionProof(user.uid);
  if (proof) headers["x-igseek-sub-proof"] = proof;
  const google = getWorkspaceAccessToken();
  if (google) headers["x-google-access-token"] = google;

  let res: Response;
  try {
    res = await fetch("/api/assistant", {
      method: "POST",
      headers,
      body: JSON.stringify({ action, data }),
    });
  } catch {
    throw new Error("Не удалось выполнить запрос. Проверьте подключение и повторите.");
  }

  const payload = (await res.json().catch(() => null)) as
    | { ok?: boolean; data?: T; error?: string }
    | null;

  if (!res.ok) {
    throw new Error(
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `Не удалось выполнить запрос (HTTP ${res.status}).`,
    );
  }

  if (auth.currentUser?.uid !== user.uid) {
    throw new Error("Аккаунт изменился. Откройте помощника заново.");
  }
  if (action === "disconnect") clearWorkspaceAccessToken();
  return (payload?.data ?? payload) as T;
}

export async function subscribeAssistantPush(): Promise<void> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("Этот браузер не поддерживает Web Push.");
  }
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Разрешите уведомления в настройках браузера.");
  }
  const { publicKey, workerPath } = await assistantRequest<{
    publicKey: string;
    workerPath: string;
  }>("push", { operation: "key" });
  await navigator.serviceWorker.register(workerPath);
  const registration = await navigator.serviceWorker.ready;
  const padding = "=".repeat((4 - (publicKey.length % 4)) % 4);
  const bytes = Uint8Array.from(
    atob((publicKey + padding).replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  const subscription =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes,
    }));
  await assistantRequest("push", {
    operation: "subscribe",
    subscription: subscription.toJSON(),
  });
}
