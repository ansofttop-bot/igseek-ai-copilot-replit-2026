import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";

type DetectedMode = "briefing" | "inbox" | "plan";

interface ActiveTaskBanner {
  mode: DetectedMode;
  label: string;
  running: boolean;
  error?: string | null;
}

interface PendingAutopilotPlan {
  id: string;
  owner: string;
  title: string;
  steps: Array<{ to?: string; start?: string; end?: string; body?: string; due?: string; id?: string; kind?: string; summary?: string; title?: string }>;
  executing: boolean;
  doneMessage?: string;
  error?: string;
}

const MODE_LABELS: Record<DetectedMode, string> = {
  briefing: "Утренний брифинг",
  inbox: "Inbox Zero — разбор почты",
  plan: "Автопилот — план действий",
};

function detectAssistantMode(text: string): DetectedMode | null {
  const q = text.toLowerCase().trim();
  if (q.length < 4 || q.length > 2000) return null;

  if (
    /(утренн[а-яё]*\s+брифинг|брифинг(\s+на\s+день|\s+дня)?|сводк[а-яё]*\s+(дня|на\s+сегодня)|morning\s+briefing|daily\s+briefing|обзор\s+дня\s+из\s+(календар|почт|задач))/i.test(
      q,
    )
  ) {
    return "briefing";
  }

  if (
    /(inbox\s*zero|инбокс\s*зеро|разбер[а-яё]*\s+(почт|входящ|письм)|разбор\s+(почт|входящ|писем)|рассортиру[а-яё]*\s+письм|какие\s+важные\s+письм|что\s+срочно\s+ответить\s+в\s+почт|triage\s+(my\s+)?inbox|sort\s+my\s+emails)/i.test(
      q,
    )
  ) {
    return "inbox";
  }

  if (
    /(автопилот|autopilot|состав[а-яё]*\s+план\s+действий|выполн[а-яё]*\s+поручени|организу[а-яё]*\s+встреч[а-яё]*\s+и\s+(отправ|напиш)|создай\s+задач[а-яё]*\s+и\s+(постав|запланиру|отправ))/i.test(
      q,
    )
  ) {
    return "plan";
  }

  return null;
}

async function callAssistantApi(
  originalFetch: typeof window.fetch,
  action: string,
  data: Record<string, unknown>,
  authHeader: string | null,
  signal?: AbortSignal | null,
): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  const headers = new Headers({ "content-type": "application/json" });
  if (authHeader) headers.set("authorization", authHeader);

  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const proof = getStoredSubscriptionProof(uid);
      if (proof) headers.set("x-igseek-sub-proof", proof);
    }
  } catch {
    // ignore
  }

  try {
    const gToken = getWorkspaceAccessToken();
    if (gToken) headers.set("x-google-access-token", gToken);
  } catch {
    // ignore
  }

  const res = await originalFetch("/api/assistant", {
    method: "POST",
    headers,
    signal: signal ?? undefined,
    body: JSON.stringify({ action, data }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: typeof payload?.error === "string" ? payload.error : `HTTP ${res.status}`,
    };
  }
  return { ok: true, status: res.status, data: payload?.data };
}

export function AutoAssistantBridge() {
  const [banner, setBanner] = useState<ActiveTaskBanner | null>(null);
  const [pendingPlan, setPendingPlan] = useState<PendingAutopilotPlan | null>(null);
  useEffect(() => auth.onAuthStateChanged(user => {
    setPendingPlan(plan => plan?.owner === user?.uid ? plan : null);
    setBanner(null);
  }), []);

  // Intercept POST /api/chat and automatically trigger Assistant mode under the hood when relevant
  useEffect(() => {
    if (typeof window === "undefined") return;
    const originalFetch = window.fetch.bind(window);

    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

      if (
        method !== "POST" ||
        !urlStr.includes("/api/chat") ||
        (init?.headers && new Headers(init.headers).get("x-igseek-internal-research") === "1")
      ) {
        return originalFetch(input, init);
      }

      let bodyObj: Record<string, any> | null = null;
      try {
        if (typeof init?.body === "string") {
          bodyObj = JSON.parse(init.body);
        }
      } catch {
        bodyObj = null;
      }

      if (!bodyObj || !Array.isArray(bodyObj.messages) || bodyObj.messages.length === 0) {
        return originalFetch(input, init);
      }

      const lastUserMsg = [...bodyObj.messages].reverse().find((m: any) => m?.role === "user");
      const promptText = String(lastUserMsg?.content || "").trim();
      const mode = detectAssistantMode(promptText);
      if (!mode) {
        return originalFetch(input, init);
      }

      const reqHeaders = new Headers(init?.headers || {});
      const authHeader = reqHeaders.get("authorization");
      const owner = auth.currentUser?.uid;

      setBanner({
        mode,
        label: MODE_LABELS[mode],
        running: true,
        error: null,
      });

      let assistantContext = "";
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const payloadData: Record<string, unknown> =
          mode === "plan" ? { prompt: promptText, timezone: tz } : { timezone: tz };

        const result = await callAssistantApi(originalFetch, mode, payloadData, authHeader, init?.signal);

        if (owner !== auth.currentUser?.uid) throw new DOMException("Account changed", "AbortError");
        if (result.ok && result.data) {
          const serialized = JSON.stringify(result.data).slice(0, 12000);
          assistantContext =
            `[IGseek Auto-Assistant executed "${mode}" automatically]\n` +
            `Live result from user's connected services:\n${serialized}\n\n` +
            `Instructions: Present these real results clearly and concisely in the user's language with structured sections, priorities, and next steps. Do not ask the user to switch modes — the mode was already activated automatically.`;

          if (owner && mode === "plan" && result.data?.id && Array.isArray(result.data?.steps)) {
            setPendingPlan({
              owner,
              id: String(result.data.id),
              title: String(result.data.title || "План автопилота"),
              steps: result.data.steps,
              executing: false,
            });
          }

          setBanner({
            mode,
            label: `${MODE_LABELS[mode]} — готово`,
            running: false,
            error: null,
          });
          window.setTimeout(() => setBanner(null), 4500);
        } else {
          assistantContext =
            `[IGseek Auto-Assistant attempted "${mode}" automatically, but returned: ${result.error || "unavailable"}]\n` +
            `Instructions: Briefly inform the user about this requirement (e.g. connecting Google or Pro subscription if mentioned in the error) and still help with their request as much as possible in chat.`;
          setBanner({
            mode,
            label: MODE_LABELS[mode],
            running: false,
            error: result.error || "Сервис недоступен",
          });
          window.setTimeout(() => setBanner(null), 5000);
        }
      } catch (error) {
        setBanner(null);
        if (error instanceof DOMException && error.name === "AbortError") throw error;
      }

      if (!assistantContext) {
        return originalFetch(input, init);
      }

      const enhancedMessages = [
        ...bodyObj.messages.slice(0, -1),
        {
          role: "user",
          content: `${promptText}\n\n${assistantContext}`,
        },
      ];

      return originalFetch(input, {
        ...init,
        body: JSON.stringify({
          ...bodyObj,
          messages: enhancedMessages,
        }),
      });
    };

    window.fetch = wrappedFetch;
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  const executePendingPlan = async () => {
    if (!pendingPlan || pendingPlan.executing) return;
    setPendingPlan((p) => (p ? { ...p, executing: true, error: undefined } : p));
    try {
      const user = auth.currentUser;
      if (!user || user.uid !== pendingPlan.owner) {
        setPendingPlan(null);
        return;
      }
      const authHeader = "Bearer " + await user.getIdToken();
      if (auth.currentUser?.uid !== user.uid) return;
      const saveRes = await callAssistantApi(
        window.fetch.bind(window),
        "savePlan",
        { planId: pendingPlan.id, title: pendingPlan.title, steps: pendingPlan.steps },
        authHeader,
      );
      if (auth.currentUser?.uid !== user.uid) return;
      if (!saveRes.ok) {
        setPendingPlan((p) =>
          p ? { ...p, executing: false, error: saveRes.error || "Не удалось подтвердить план" } : p,
        );
        return;
      }
      const res = await callAssistantApi(
        window.fetch.bind(window),
        "execute",
        { planId: pendingPlan.id, confirmed: true },
        authHeader,
      );
      if (res.ok && pendingPlan.steps.every(step => step.id && res.data?.results?.[step.id]?.state === "done")) {
        setPendingPlan((p) =>
          p ? { ...p, executing: false, doneMessage: "План успешно выполнен." } : p,
        );
        window.setTimeout(() => setPendingPlan(null), 4000);
      } else {
        setPendingPlan((p) =>
          p ? { ...p, executing: false, error: res.error || "Не все шаги подтверждены. Проверьте результаты в ассистенте." } : p,
        );
      }
    } catch {
      setPendingPlan((p) =>
        p ? { ...p, executing: false, error: "Ошибка сети при выполнении плана" } : p,
      );
    }
  };

  return (
    <>
      {banner && (
        <div
          className="fixed top-[calc(1rem+env(safe-area-inset-top))] left-1/2 z-50 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-border/80 bg-background/90 px-3.5 py-1.5 text-xs shadow-lg backdrop-blur-xl"
          role="status"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              banner.error
                ? "bg-amber-500"
                : banner.running
                  ? "animate-pulse bg-primary"
                  : "bg-emerald-500"
            }`}
          />
          <span className="font-medium text-foreground">{banner.label}</span>
          {banner.error && (
            <>
              <span className="break-words text-[11px] text-muted-foreground">{banner.error}</span>
              <button type="button" className="rounded-xl border px-3 py-2 font-medium" onClick={() => {
                setBanner(null);
                window.dispatchEvent(new Event("igseek:open-assistant"));
              }}>Открыть ассистента</button>
            </>
          )}
        </div>
      )}

      {pendingPlan && (
        <div
          className="fixed bottom-28 left-1/2 z-40 w-[min(92vw,500px)] -translate-x-1/2 rounded-2xl border border-border/80 bg-background/95 p-3.5 shadow-2xl backdrop-blur-xl"
          role="dialog"
          aria-label="Подтверждение автопилота"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-foreground">
                Автопилот: {pendingPlan.title}
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Подтвердите выполнение {pendingPlan.steps.length} шагов:
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingPlan(null)}
              className="rounded-lg px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent"
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>

          <ul className="mt-2 max-h-[35dvh] space-y-1 overflow-y-auto text-xs text-muted-foreground">
            {pendingPlan.steps.map((s, idx) => (
              <li key={s.id || idx} className="break-words">
                {idx + 1}. {s.kind} · {s.summary || s.title || "Действие"}
                <p>{[s.to, s.start, s.end, s.due].filter(Boolean).join(" · ")}</p>
                {s.body && <p className="whitespace-pre-wrap">{s.body}</p>}
              </li>
            ))}
          </ul>

          {pendingPlan.error && (
            <p className="mt-2 text-[11px] text-destructive">{pendingPlan.error}</p>
          )}
          {pendingPlan.doneMessage && (
            <p className="mt-2 text-[11px] font-medium text-emerald-500">{pendingPlan.doneMessage}</p>
          )}

          {!pendingPlan.doneMessage && (
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingPlan(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={pendingPlan.executing}
                onClick={executePendingPlan}
                className="rounded-lg bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {pendingPlan.executing ? "Выполняю..." : "Выполнить план"}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
