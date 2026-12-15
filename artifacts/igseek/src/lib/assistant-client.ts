import { assistantAction } from "@workspace/api-client-react";
import { auth } from "./firebase";
import { getStoredSubscriptionProof } from "./subscription-client";
import { clearWorkspaceAccessToken, getWorkspaceAccessToken } from "./google-workspace-auth";
import type { AssistantInput } from "@workspace/api-client-react";

export async function assistantRequest<T>(action: AssistantInput["action"], data: Record<string, unknown> = {}): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error("Войдите в аккаунт IGseek.");
  const headers: Record<string, string> = { Authorization: `Bearer ${await user.getIdToken()}` };
  const proof = getStoredSubscriptionProof(user.uid);
  if (proof) headers["x-igseek-sub-proof"] = proof;
  const google = getWorkspaceAccessToken();
  if (google) headers["x-google-access-token"] = google;
  try {
    const result = await assistantAction({ action, data }, { headers });
    if (auth.currentUser?.uid !== user.uid) throw new Error("Аккаунт изменился. Откройте помощника заново.");
    if (action === "disconnect") clearWorkspaceAccessToken();
    return result.data as T;
  } catch (err: any) {
    throw new Error(typeof err?.data?.error === "string" ? err.data.error : "Не удалось выполнить запрос. Проверьте подключение и повторите.");
  }
}

export async function subscribeAssistantPush(): Promise<void> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) throw new Error("Этот браузер не поддерживает Web Push.");
  if (await Notification.requestPermission() !== "granted") throw new Error("Разрешите уведомления в настройках браузера.");
  const { publicKey, workerPath } = await assistantRequest<{publicKey:string;workerPath:string}>("push", { operation: "key" });
  await navigator.serviceWorker.register(workerPath);
  const registration = await navigator.serviceWorker.ready;
  const padding = "=".repeat((4 - publicKey.length % 4) % 4);
  const bytes = Uint8Array.from(atob((publicKey + padding).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
  await assistantRequest("push", { operation:"subscribe", subscription:subscription.toJSON() });
}
