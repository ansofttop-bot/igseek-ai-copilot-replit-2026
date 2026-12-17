import { useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Crown,
  Flame,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
 * Subscription settings tab rendered inside ProfileModal ("Subscription" tab).
 * Displays Free vs Pro vs Ultra tier capabilities and provides one-time license key activation
 * for both IGseek Pro and IGseek Ultra keys (exact duration encoded in server registry).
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
  const isRu = lang === "ru";
  const isUltra = Boolean(subscription.isUltra || subscription.plan === "ultra");
  const activePlanName = isUltra ? "IGseek Ultra" : subscription.isPro ? "IGseek Pro" : t("Free plan");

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
            ? `Подписка ${nextName} синхронизирована с аккаунтом!`
            : `${nextName} synced with your account!`
          : isRu
            ? "Аккаунт проверен: активен план Free."
            : "Account checked: Free plan active.",
      );
    } catch (err: any) {
      toast.error(
        err?.message ||
          (isRu ? "Не удалось синхронизировать подписку." : "Failed to sync subscription."),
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
          ? "Проверьте полный ключ IGSK: 3 или 5 групп после префикса."
          : "Enter a complete IGSK key (3 or 5 groups after the prefix).",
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
          ? "Войдите в аккаунт IGseek (через Google), чтобы активировать ключ Pro или Ultra."
          : "Sign in to your IGseek account to activate a Pro or Ultra key.";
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
      const tierLabel = res.subscription.isUltra || res.subscription.plan === "ultra" ? "IGseek Ultra" : "IGseek Pro";
      toast.success(
        res.recovered
          ? isRu
            ? `Подписка ${tierLabel} по этому ключу успешно восстановлена!`
            : `Your ${tierLabel} subscription for this key has been restored!`
          : isRu
            ? `Ключ активирован — ${tierLabel} подключён на ${grantedDays} дн.!`
            : `Key redeemed — ${tierLabel} is active for ${grantedDays} days!`,
      );
    } catch (err: any) {
      const msg =
        err?.message ||
        (isRu ? "Не удалось активировать ключ." : "Failed to activate license key.");
      setErrorText(msg);
      toast.error(msg);
    } finally {
      activationLock.current = false;
      setActivating(false);
    }
  };

  const isLifetime = subscription.isPro && subscription.daysLeft > 3650;
  const formattedExpiry = subscription.expiresAt
    ? new Date(subscription.expiresAt).toLocaleDateString(localeFor(lang), {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div className="ig-plan-panel space-y-4">
      {/* Current Plan Status Card */}
      <div
        className={`rounded-2xl border p-4 space-y-3 ${
          isUltra
            ? "border-violet-500/50 bg-gradient-to-br from-violet-500/15 via-fuchsia-500/10 to-amber-500/10"
            : subscription.isPro
              ? "border-brand/40 bg-brand/10"
              : "border-border/80 bg-surface-elevated/40"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              {isUltra ? (
                <Flame className="h-4 w-4 text-violet-400" />
              ) : (
                <Crown
                  className={`h-4 w-4 ${subscription.isPro ? "text-brand" : "text-muted-foreground"}`}
                />
              )}
              <span className="text-sm font-semibold text-foreground">
                {activePlanName}
              </span>
              {isUltra ? (
                <span className="rounded-md bg-gradient-to-r from-violet-600 via-fuchsia-600 to-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                  ULTRA
                </span>
              ) : (
                subscription.isPro && (
                  <span className="rounded-md bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {t("Active plan")}
                  </span>
                )
              )}
              {!subscription.isPro && subscription.status === "expired" && (
                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  {t("Expired")}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {subscription.isPro
                ? isLifetime
                  ? isRu
                    ? "Активна бессрочно · синхронизирована с аккаунтом"
                    : "Active permanently · synced with account"
                  : `${t("Valid until")} ${formattedExpiry || "—"} · ${subscription.daysLeft} ${t("d. left")}`
                : t("Unlimited Chat, Engine, Flow & Photos on standard models.")}
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-bold text-foreground">
              {isLifetime
                ? isRu
                  ? "Бессрочно"
                  : "Lifetime"
                : isRu
                  ? `${subscription.durationDays || 30} дн.`
                  : `${subscription.durationDays || 30} days`}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {isLifetime ? (isUltra ? "Ultra" : "Pro") : isRu ? "по ключу" : "by key"}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
          {subscription.isPro && subscription.lastKeyId ? (
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium truncate">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                #{subscription.lastKeyId.slice(0, 14)}
              </span>
            </span>
          ) : (
            <span className="truncate">
              {isRu ? "Облачная синхронизация аккаунта" : "Cloud account sync"}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleSyncAccount()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/70 hover:bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
            {isRu ? "Синхронизировать" : "Sync"}
          </button>
        </div>
      </div>

      {/* Plan Comparison: Free / Pro / Ultra */}
      <div className="ig-plan-comparison grid grid-cols-1 gap-2.5">
        {/* ULTRA Tier Card */}
        <div className="rounded-xl border border-violet-500/50 bg-gradient-to-br from-violet-500/12 via-fuchsia-500/8 to-amber-500/8 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 text-violet-400" />
              IGseek Ultra
            </span>
            <span className="rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-2 py-0.5 text-[10px] font-bold text-white">
              {isRu ? "ФЛАГМАН" : "FLAGSHIP"}
            </span>
          </div>
          <ul className="space-y-1.5 text-[11px] text-foreground/90">
            <li className="flex items-start gap-1.5">
              <Check className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
              <span>
                {isRu
                  ? "Выбор из 9 флагманских моделей: GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro, GLM 5.4, Nemotron 3 Ultra"
                  : "Pick from 9 flagship models: GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro, GLM 5.4, Nemotron 3 Ultra"}
              </span>
            </li>
            <li className="flex items-start gap-1.5">
              <Check className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
              <span>
                {isRu
                  ? "👑 Супер-Совет ИИ из 3 разных флагманов одновременно (GPT-6.3 + Grok 4.7 + DeepSeek V4 Pro)"
                  : "👑 3-Model Super Council running GPT-6.3 + Grok 4.7 + DeepSeek V4 Pro in parallel"}
              </span>
            </li>
            <li className="flex items-start gap-1.5">
              <Check className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
              <span>
                {isRu
                  ? "Увеличенный лимит генерации (16K токенов) + субагенты на выбранной флагманской модели + все функции Pro"
                  : "Extended 16K output budget + subagents on your flagship model + all Pro features"}
              </span>
            </li>
          </ul>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-brand/45 bg-brand/5 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5 text-brand" />
                Pro
              </span>
              <span className="text-[11px] font-mono font-semibold text-brand">
                {isRu ? "2–30 дней" : "2–30 days"}
              </span>
            </div>
            <ul className="space-y-1.5 text-[11px] text-foreground/90">
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" />
                <span>{isRu ? "⚔️ Совет ИИ (2 эксперта)" : "⚔️ AI Council (2 experts)"}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" />
                <span>{isRu ? "Безлимит Фото, Flow, Engine, Память" : "Unlimited Photos, Flow, Engine, Memory"}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" />
                <span>{isRu ? "Deep Reasoning (до Макс.), озвучка, экспорт .md" : "Deep Reasoning (up to Max), Voice, .md export"}</span>
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-border/70 bg-surface-elevated/30 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">{t("Free")}</span>
              <span className="text-[11px] font-mono text-muted-foreground">
                {isRu ? "Базовый" : "Base"}
              </span>
            </div>
            <ul className="space-y-1.5 text-[11px] text-muted-foreground">
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>{isRu ? "Безлимитный чат и веб-поиск" : "Unlimited Chat & web search"}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>{isRu ? "5 фото / сутки · 4 Flow & 4 Engine" : "5 photos / day · 4 Flow & 4 Engine"}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>{isRu ? "До 12 фактов в памяти" : "Up to 12 Cloud Memories"}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* License Key Redemption Form */}
      <form
        onSubmit={(e) => void handleRedeem(e)}
        className="rounded-xl border border-border/80 bg-surface-elevated/40 p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <KeyRound className="h-3.5 w-3.5 text-brand" />
            <span>
              {subscription.isPro
                ? isRu
                  ? "Продлить или улучшить подписку ключом"
                  : "Extend or upgrade with a key"
                : isRu
                  ? "Активация ключа Pro / Ultra"
                  : "Activate Pro / Ultra license key"}
            </span>
          </div>
          <span className="text-[10px] font-mono text-muted-foreground">
            {isRu ? "Pro & Ultra" : "Pro & Ultra"}
          </span>
        </div>

        <div className="space-y-2">
          <input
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
            className="w-full rounded-xl border border-border/80 bg-background/80 px-3.5 py-2.5 text-xs font-mono tracking-wider text-foreground placeholder:text-muted-foreground/60 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
          />

          {errorText && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-500 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={activating}
          className="w-full rounded-xl bg-[var(--brand)] hover:brightness-110 text-white py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-sm"
        >
          {activating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {isRu ? "Активация ключа…" : "Activating key…"}
            </>
          ) : isGuest ? (
            isRu ? "Войти для активации ключа" : "Sign in to activate key"
          ) : subscription.isPro ? (
            isRu ? "Активировать / продлить ключ" : "Redeem / extend key"
          ) : (
            isRu ? "Активировать ключ" : "Activate key"
          )}
        </button>

        <p className="text-[10px] text-center text-muted-foreground leading-relaxed">
          {isRu
            ? "Поддерживаются ключи IGseek Pro и IGseek Ultra (2, 3, 4, 5, 30 дней). Подписка автоматически привязывается к вашему аккаунту."
            : "Supports IGseek Pro and IGseek Ultra keys (2, 3, 4, 5, 30 days). Subscriptions sync automatically with your account."}
        </p>
      </form>
    </div>
  );
}
