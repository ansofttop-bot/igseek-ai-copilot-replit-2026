import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import { useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  KeyRound,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchSubscriptionStatus,
  redeemLicenseKey,
  redemptionMessage,
  type ClientSubscriptionState,
} from "@/lib/subscription-client";
import { normalizeLicenseKey, isValidLicenseKeyFormat } from "@/lib/license-key-format";
import { localeFor, type LangCode } from "@/lib/i18n";

/**
 * Subscription & License Key desk rendered inside ProfileModal and APK settings.
 * Redesigned with quiet chrome, 4px rhythm, tactile key activation focus,
 * and clean Free / Pro / Ultra capability breakdown.
 */
interface SubscriptionPanelProps {
  selectedPlan?: "pro" | "ultra";
  uid: string;
  email?: string;
  isGuest: boolean;
  lang: LangCode;
  t: (key: string) => string;
  subscription: ClientSubscriptionState;
  getToken: (forceRefresh?: boolean) => Promise<string>;
  onSubscriptionChange: (next: ClientSubscriptionState) => void;
  onRequestAuth?: () => void;
}

export function SubscriptionPanel({
  selectedPlan,
  uid,
  isGuest,
  lang,
  t,
  subscription,
  getToken,
  onSubscriptionChange,
  onRequestAuth,
}: SubscriptionPanelProps) {
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const activationLock = useRef(false);
  const [syncing, setSyncing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isRu = lang === "ru";
  const isUltra = Boolean(subscription.isUltra || subscription.plan === "ultra");
  const isPro = Boolean(subscription.isPro);
  const activePlanName = isUltra ? "IGseek Ultra" : isPro ? "IGseek Pro" : t("Free plan");

  const normalizedKey = normalizeLicenseKey(licenseKey);
  const keyLooksValid = normalizedKey.length > 0 && isValidLicenseKeyFormat(normalizedKey);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setLicenseKey(text.trim());
        if (errorText) setErrorText(null);
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const handleSyncAccount = async () => {
    if (isGuest) {
      onRequestAuth?.();
      return;
    }
    if (syncing) return;
    setSyncing(true);
    try {
      const token = await getToken(true);
      if (!token) {
        onRequestAuth?.();
        return;
      }
      const next = await fetchSubscriptionStatus(token, uid, { requireServer: true });
      onSubscriptionChange(next);
      const nextName = next.isUltra || next.plan === "ultra" ? "IGseek Ultra" : "IGseek Pro";
      toast.success(
        next.isPro
          ? isRu
            ? `Подписка ${nextName} синхронизирована с аккаунтом`
            : `${nextName} synced with your account`
          : isRu
            ? "Аккаунт проверен: активен тариф Free"
            : "Account checked: Free plan active",
      );
    } catch (err: any) {
      toast.error(
        err?.message ||
          (isRu ? "Не удалось синхронизировать подписку" : "Failed to sync subscription"),
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleRedeem = async (e?: FormEvent) => {
    e?.preventDefault();
    setErrorText(null);
    if (isGuest) {
      onRequestAuth?.();
      return;
    }
    const clean = normalizeLicenseKey(licenseKey);
    if (!isValidLicenseKeyFormat(clean)) {
      setErrorText(
        isRu
          ? "Введите полный ключ IGSK: 3 или 5 групп после префикса"
          : "Enter a complete IGSK key (3 or 5 groups after the prefix)",
      );
      return;
    }
    if (activationLock.current) return;
    activationLock.current = true;
    setActivating(true);
    try {
      const token = await getToken();
      if (!token) {
        const msg = isRu
          ? "Войдите в аккаунт IGseek, чтобы активировать ключ Pro или Ultra"
          : "Sign in to your IGseek account to activate a Pro or Ultra key";
        setErrorText(msg);
        toast.error(msg);
        onRequestAuth?.();
        return;
      }
      const res = await redeemLicenseKey(token, clean, uid).catch(async (err) => {
        if (err?.status !== 401) throw err;
        const fresh = await getToken(true);
        if (!fresh) throw err;
        return redeemLicenseKey(fresh, clean, uid);
      });
      onSubscriptionChange(res.subscription);
      setLicenseKey("");
      setErrorText(null);
      toast.success(redemptionMessage(res, isRu));
    } catch (err: any) {
      const msg =
        err?.message ||
        (isRu ? "Не удалось активировать ключ" : "Failed to activate license key");
      setErrorText(msg);
      toast.error(msg);
    } finally {
      activationLock.current = false;
      setActivating(false);
    }
  };

  const isLifetime = isPro && subscription.daysLeft > 3650;
  const isExpired = !isPro && subscription.status === "expired";
  const formattedExpiry = subscription.expiresAt
    ? new Date(subscription.expiresAt).toLocaleDateString(localeFor(lang), {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  const tiers = [
    {
      id: "ultra" as const,
      name: "IGseek Ultra",
      meta: isRu ? "Включает Pro" : "Includes Pro",
      active: isUltra,
      accent: true,
      features: isRu
        ? ["Расширенный выбор моделей", "Супер-Совет ИИ", "Субагенты на выбранной модели"]
        : ["Extended model selection", "Super Council", "Subagents on your chosen model"],
    },
    {
      id: "pro" as const,
      name: "IGseek Pro",
      meta: isRu ? "от 1 дня" : "From 1 day",
      active: isPro && !isUltra,
      accent: false,
      features: isRu
        ? [
            "Совет ИИ из 2 экспертов и глубокое рассуждение до уровня Max",
            "Фото с часовым лимитом студийного режима, планы ассистента, Engine и облачная память",
            "Озвучка ответов, экспорт в Markdown и фоновый Автопилот Google",
          ]
        : [
            "2-expert AI Council and Deep Reasoning up to Max effort",
            "Photos with hourly studio limits, Assistant plans, Engine and Cloud Memory",
            "Voice playback, Markdown export, and Google Autopilot",
          ],
    },
    {
      id: "free" as const,
      name: t("Free"),
      meta: isRu ? "Базовый" : "Base",
      active: !isPro,
      accent: false,
      features: isRu
        ? [
            "Чат и веб-поиск",
            "5 фото в сутки, 4 запуска планов ассистента и 4 запуска Engine",
            "До 12 фактов в облачной памяти",
          ]
        : [
            "Chat and web search",
            "5 photos per day, 4 Assistant plan runs, and 4 Engine runs",
            "Up to 12 saved facts in Cloud Memory",
          ],
    },
  ];

  return (
    <div className="ig-plan-panel ig-license space-y-5">
      {selectedPlan && <p className="text-sm font-medium">
        {isRu ? "Активация" : "Activate"} IGseek {selectedPlan === "pro" ? "Pro" : "Ultra"}.{" "}
        {isRu ? "Тариф и срок определяются ключом." : "Your key determines the plan and duration."}
      </p>}
      {/* 1. Active Plan Status Bar */}
      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isPro
                    ? "bg-[var(--brand)]"
                    : isExpired
                      ? "bg-amber-500/80"
                      : "bg-muted-foreground/45"
                }`}
              />
              <h2 className="text-[15px] font-medium tracking-[-0.01em] text-foreground truncate">
                {activePlanName}
              </h2>
              {isExpired && (
                <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  {t("Expired")}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed tabular-nums">
              {isPro
                ? isLifetime
                  ? isRu
                    ? "Активна бессрочно · синхронизирована с аккаунтом"
                    : "Active permanently · synced with account"
                  : isRu
                    ? `Осталось ${subscription.daysLeft} дн. · действует до ${formattedExpiry || "—"}`
                    : `${subscription.daysLeft} days left · valid until ${formattedExpiry || "—"}`
                : isRu
                  ? "Базовый доступ к чату, поиску и стандартным моделям"
                  : "Standard access to chat, search, and base models"}
            </p>
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="text-sm font-medium text-foreground">
              {isPro
                ? isLifetime
                  ? isRu
                    ? "Бессрочно"
                    : "Lifetime"
                  : isRu
                    ? `${subscription.durationDays || 30} дн.`
                    : `${subscription.durationDays || 30} days`
                : isRu
                  ? "Free"
                  : "Free"}
            </div>
            <div className="text-[11px] font-mono text-muted-foreground">
              {isPro && subscription.lastKeyId
                ? `#${subscription.lastKeyId.slice(0, 10)}`
                : isRu
                  ? "по ключу"
                  : "license key"}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="text-xs text-muted-foreground truncate">
            {isRu ? "Синхронизация статуса с аккаунтом" : "Account status sync"}
          </span>
          <button
            type="button"
            onClick={() => void handleSyncAccount()}
            disabled={syncing}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-muted-foreground ${syncing ? "animate-spin" : ""}`} strokeWidth={1.5} />
            {isRu ? "Обновить" : "Sync"}
          </button>
        </div>
      </section>

      {/* 2. License Key Activation Deck (Primary Action) */}
      <form
        onSubmit={(e) => void handleRedeem(e)}
        className="ig-license-form rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
            <h3 className="text-sm font-medium text-foreground truncate">
              {isPro
                ? isRu
                  ? "Продлить или обновить ключ"
                  : "Extend or upgrade with a key"
                : isRu
                  ? "Активация лицензионного ключа"
                  : "Activate license key"}
            </h3>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
            {keyLooksValid
              ? isRu
                ? "Формат верный"
                : "Valid format"
              : "IGSK"}
          </span>
        </div>

        <div className="space-y-2">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              aria-invalid={Boolean(errorText)}
              value={licenseKey}
              onChange={(e) => {
                setLicenseKey(e.target.value);
                if (errorText) setErrorText(null);
              }}
              placeholder="IGSK-XXXX-XXXX-XXXX"
              aria-label={isRu ? "Ключ активации" : "License key"}
              maxLength={128}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              disabled={activating}
              className={`h-11 w-full rounded-lg border bg-background pl-3.5 pr-20 font-mono text-[13px] tracking-[0.06em] text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 transition-[border-color,box-shadow] ${
                errorText
                  ? "border-destructive/60 focus:border-destructive focus:ring-destructive/15"
                  : keyLooksValid
                    ? "border-[var(--brand)]/70 focus:border-[var(--brand)] focus:ring-[var(--brand)]/15"
                    : "border-border focus:border-[var(--brand)] focus:ring-[var(--brand)]/15"
              }`}
            />
            <div className="absolute right-1.5 flex items-center gap-1">
              {licenseKey && !activating && (
                <button
                  type="button"
                  onClick={() => {
                    setLicenseKey("");
                    setErrorText(null);
                    inputRef.current?.focus();
                  }}
                  aria-label={isRu ? "Очистить поле" : "Clear key"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePaste()}
                disabled={activating}
                title={isRu ? "Вставить из буфера" : "Paste from clipboard"}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
              >
                <ClipboardPaste className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span className="hidden sm:inline">{isRu ? "Вставить" : "Paste"}</span>
              </button>
            </div>
          </div>

          {errorText && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={activating}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white hover:opacity-92 active:scale-[0.99] transition-[opacity,transform] cursor-pointer disabled:opacity-55"
        >
          {activating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              {isRu ? "Активация ключа…" : "Activating key…"}
            </>
          ) : isGuest ? (
            isRu ? "Войти для активации ключа" : "Sign in to activate key"
          ) : isPro ? (
            isRu ? "Активировать или продлить ключ" : "Redeem or extend key"
          ) : (
            isRu ? "Активировать ключ" : "Activate key"
          )}
        </button>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {isRu
            ? "Срок подписки Pro или Ultra указан для каждого ключа. Отсчёт начинается с момента активации."
            : "Each Pro or Ultra key has its own duration, starting at activation."}
        </p>
        <nav className="flex flex-wrap gap-x-4 text-xs text-brand" aria-label={isRu ? "Помощь с подпиской" : "Subscription help"}>
          {[
            ["https://t.me/SMIling_O_O", isRu ? "Поддержка" : "Support"],
            [USER_AGREEMENT_URL, isRu ? "Соглашение" : "Terms"],
            [PRIVACY_POLICY_URL, isRu ? "Конфиденциальность" : "Privacy"],
          ].map(([href, label]) => (
            <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">{label}</a>
          ))}
        </nav>
      </form>

      {/* 3. Structured Tier Specification */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-medium text-muted-foreground">
            {isRu ? "Сравнение тарифов" : "Plan breakdown"}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            Ultra · Pro · Free
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface divide-y divide-border">
          {tiers.map((tier) => (
            <details
              key={tier.id}
              className={`ig-tier ${tier.active ? "is-current" : ""}`}
            >
              <summary className="ig-tier-summary">
                <span className="flex items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      tier.active
                        ? "bg-[var(--brand)]"
                        : tier.accent
                          ? "bg-foreground/70"
                          : "bg-muted-foreground/35"
                    }`}
                  />
                  <span className="text-[13px] font-medium text-foreground">
                    {tier.name}
                  </span>
                  {tier.active && (
                    <span className="font-mono text-[11px] text-[var(--brand)]">
                      {isRu ? "текущий" : "current"}
                    </span>
                  )}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {tier.meta}
                </span>
              </summary>

              <ul className="space-y-1.5">
                {tier.features.map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground"
                  >
                    <Check
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        tier.id === "free" ? "text-muted-foreground/60" : "text-[var(--brand)]"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span className={tier.id === "free" ? "text-muted-foreground" : "text-foreground/90"}>
                      {feat}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
