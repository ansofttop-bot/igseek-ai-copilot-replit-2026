import {photoPolicyCopy} from "@/lib/photo-policy-copy";
import { useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertCircle, Check, Crown, KeyRound, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useLang } from "@/lib/i18n";
import { normalizeLicenseKey, isValidLicenseKeyFormat } from "@/lib/license-key-format";
import {
  redeemLicenseKey,
  redemptionMessage,
  type ClientSubscriptionState,
} from "@/lib/subscription-client";

/**
 * Post-registration Pro offer modal shown once right after signup.
 * Allows instant activation via a one-time IGseek Pro or Ultra license key or continuing on Free.
 */
interface RegistrationProOfferModalProps {
  uid: string;
  email?: string;
  t: (key: string) => string;
  getToken: () => Promise<string>;
  onDismiss: () => void;
  onSubscriptionChange?: (next: ClientSubscriptionState) => void;
}

export function RegistrationProOfferModal({
  uid,
  t,
  getToken,
  onDismiss,
  onSubscriptionChange,
}: RegistrationProOfferModalProps) {
  const lang=useLang(),isRu=lang==="ru";
  const photoPolicy=photoPolicyCopy[lang];
  const [licenseKey, setLicenseKey] = useState("");
  const submitting = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleActivate = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submitting.current) return;
    const clean = normalizeLicenseKey(licenseKey);
    if (!isValidLicenseKeyFormat(clean)) {
      setErrorText(isRu ? "Введите полный ключ IGSK." : "Enter a complete IGSK key.");
      return;
    }
    submitting.current = true;
    setLoading(true);
    setErrorText(null);
    try {
      const token = await getToken();
      if (!token) {
        const msg = isRu ? "Войдите в IGseek, чтобы активировать ключ." : "Sign in to IGseek to activate your key.";
        setErrorText(msg);
        toast.error(msg);
        return;
      }
      const res = await redeemLicenseKey(token, clean, uid);
      onSubscriptionChange?.(res.subscription);
      toast.success(redemptionMessage(res, isRu));
      onDismiss();
    } catch (err: any) {
      const msg = err?.message || (isRu ? "Не удалось активировать ключ." : "Could not activate key.");
      setErrorText(msg);
      toast.error(msg);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onDismiss(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="ig-key-shade" />
        <Dialog.Content className="ig-key-sheet space-y-4" onPointerDownOutside={e => e.preventDefault()}
          onOpenAutoFocus={event => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            heading.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            if (opener.current?.isConnected && opener.current !== document.body) {
              event.preventDefault();
              opener.current.focus({ preventScroll: true });
            }
          }}>

        <button
          type="button"
          onClick={onDismiss}
          className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
          aria-label={t("Close")}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-2 pr-8">
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-brand/15 px-2.5 py-1 text-[11px] font-semibold text-brand">
            <Crown className="h-3.5 w-3.5" />
            IGseek Pro · Ultra
          </div>
          <Dialog.Title ref={heading} tabIndex={-1} className="text-lg font-semibold tracking-tight text-foreground">
            {isRu ? "Активировать подписку" : "Activate your subscription"}
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground leading-relaxed">
            {isRu
              ? "Введите ключ IGseek Pro или Ultra. Тариф и срок подписки зависят от ключа."
              : "Enter your IGseek Pro or Ultra key. Your key determines the plan and duration."}
          </Dialog.Description>
        </div>

        <div className="rounded-xl border border-brand/30 bg-brand/5 p-4 space-y-2.5">
          <span className="text-xs font-semibold text-foreground">
            {isRu ? "Возможности Pro и Ultra" : "Pro and Ultra features"}
          </span>
          <ul className="space-y-1.5 text-xs text-foreground/90">
            {[
              t("AI Council mode: 2 parallel experts synthesize a verified master answer"),
              t("1-click Magic Prompt Enhancer & AI Voice Read-Aloud on every reply"),
              t("Long-press Retry to switch back to past reply versions"),
              "Pro: "+photoPolicy.pro,
              "Ultra: "+photoPolicy.ultra,
              isRu ? "Планы ассистента и Engine" : "Assistant plans and Engine",
              t("Reference photo editing, plan Autopilot, Pro Agents & .md export"),
            ].map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <Check className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        <form onSubmit={(e) => void handleActivate(e)} className="space-y-3">
          <div className="space-y-2">
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                aria-invalid={Boolean(errorText)}
                value={licenseKey}
                onChange={(e) => {
                  setLicenseKey(e.target.value);
                  if (errorText) setErrorText(null);
                }}
                placeholder="IGSK-XXXX-XXXX-XXXX"
                maxLength={128}
                aria-label={isRu ? "Ключ активации" : "License key"}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                disabled={loading}
                className="w-full rounded-xl border border-border/80 bg-surface-elevated/60 pl-9 pr-3.5 py-2.5 text-xs font-mono tracking-wider text-foreground placeholder:text-muted-foreground/60 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
              />
            </div>
            {errorText && (
              <div role="alert" className="flex items-start gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-500 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-0.5">
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[var(--brand)] hover:brightness-110 text-white py-2.5 px-4 min-h-11 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isRu ? "Активация ключа…" : "Activating key…"}
                </>
              ) : (
                isRu ? "Активировать ключ" : "Activate key"
              )}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="w-full rounded-xl border border-border/70 bg-transparent hover:bg-surface-elevated/60 text-muted-foreground hover:text-foreground py-2 px-4 text-xs font-medium transition-colors cursor-pointer"
            >
              {t("Continue on Free plan")}
            </button>
          </div>
        </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
