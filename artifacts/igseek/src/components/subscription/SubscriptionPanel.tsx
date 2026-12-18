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
  syncSubscriptionProofToProfileFallback,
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
  const keyGroupCount = normalizedKey ? normalizedKey.split("-").filter(Boolean).length : 0;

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
      const token = await getToken();
      if (!token) {
        onRequestAuth?.();
        return;
      }
      const next = await fetchSubscriptionStatus(token, uid);
      onSubscriptionChange(next);
      if (next.isPro && next.proof) {
        await syncSubscriptionProofToProfileFallback(uid, next, { force: true, retries: 2 });
      }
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
      const grantedDays = res.subscription.durationDays || 30;
      const tierLabel =
        res.subscription.isUltra || res.subscription.plan === "ultra"
          ? "IGseek Ultra"
          : "IGseek Pro";
      toast.success(
        res.recovered
          ? isRu
            ? `Подписка ${tierLabel} по этому ключу восстановлена`
            : `${tierLabel} subscription for this key restored`
          : isRu
            ? `Ключ активирован — ${tierLabel} на ${grantedDays} дн.`
            : `Key activated — ${tierLabel} active for ${grantedDays} days`,
      );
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
      meta: isRu ? "9 моделей · 16K" : "9 models · 16K",
      active: isUltra,
      accent: true,
      features: isRu
        ? [
            "Выбор из 9 флагманских моделей: GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro, GLM 5.4, Nemotron 3 Ultra",
            "Супер-Совет ИИ из 3 моделей параллельно (GPT-6.3, Grok 4.7, DeepSeek V4 Pro)",
            "Лимит генерации 16K токенов, субагенты на выбранной модели и все возможности Pro",
          ]
        : [
            "Choose from 9 flagship models: GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro, GLM 5.4, Nemotron 3 Ultra",
            "3-model Super Council running GPT-6.3, Grok 4.7, and DeepSeek V4 Pro in parallel",
            "Extended 16K output budget, subagents on your chosen model, and all Pro capabilities",
          ],
    },
    {
      id: "pro" as const,
      name: "IGseek Pro",
      meta: isRu ? "2–30 дней" : "2–30 days",
      active: isPro && !isUltra,
      accent: false,
      features: isRu
        ? [
            "Совет ИИ из 2 экспертов и глубокое рассуждение до уровня Max",
            "Безлимитные Фото, Flow, Engine и облачная память",
            "Озвучка ответов, экспорт в Markdown и фоновый Автопилот Google",
          ]
        : [
            "2-expert AI Council and Deep Reasoning up to Max effort",
            "Unlimited Photos, Flow, Engine, and Cloud Memory",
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
            "Безлимитный чат, веб-поиск и терминал Debian Linux",
            "5 фото в сутки, 4 запуска Flow и 4 запуска Engine",
            "До 12 фактов в облачной памяти",
          ]
        : [
            "Unlimited chat, web search, and Debian Linux terminal",
            "5 photos per day, 4 Flow runs, and 4 Engine runs",
            "Up to 12 saved facts in Cloud Memory",
          ],
    },
  ];

  return (
    <div className="ig-plan-panel space-y-5">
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
        className="rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-4"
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
              : normalizedKey
                ? `${keyGroupCount}/4`
                : "IGSK"}
          </span>
        </div>

        <div className="space-y-2">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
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
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white hover:opacity-92 active:scale-[0.99] transition-[opacity,transform] cursor-pointer disabled:opacity-55"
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
            ? "Поддерживаются ключи IGseek Pro и IGseek Ultra на 2, 3, 4, 5 и 30 дней. Подписка привязывается к аккаунту автоматически."
            : "Supports IGseek Pro and IGseek Ultra keys for 2, 3, 4, 5, and 30 days. Subscriptions sync to your account automatically."}
        </p>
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
            <div
              key={tier.id}
              className={`p-4 space-y-2.5 ${tier.active ? "bg-muted/35" : ""}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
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
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {tier.meta}
                </span>
              </div>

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
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
