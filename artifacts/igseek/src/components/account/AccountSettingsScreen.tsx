import { useId, useRef, useState, type FormEvent, type ReactNode, type CSSProperties } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight, Check, ChevronRight, Cloud, Globe, Headphones, Image as ImageIcon,
  LogOut, RefreshCw, ShieldCheck, Sparkles, UserRound, Palette,
  type LucideIcon,
} from "lucide-react";
import { IgseekMark } from "@/components/auth/IgseekMark";
import { localeFor, type LangCode } from "@/lib/i18n";
import type { ClientSubscriptionState } from "@/lib/subscription-client";
import { isLifetimeTerm } from "@/lib/subscription-term";
import type { CloudSyncState } from "@/lib/cloud-sync";
import "./account-screen.css";
import {CreatorAccountEntry} from "@/components/creator/CreatorAccountEntry";
import {OwnerAccountEntry} from "@/components/owner/OwnerAccountEntry";
import {useOwnerIdentity} from "@/components/owner/owner-identity";
import {OwnerMainProfile} from "./OwnerMainProfile";

interface AccountSettingsScreenProps {
  user: { id: string; name: string; email: string; since: string };
  isGuest: boolean;
  canEditName: boolean;
  photoUrl?: string | null;
  subscription: ClientSubscriptionState;
  isCloudAccount: boolean;
  sync: CloudSyncState;
  syncing: boolean;
  imageUsage: number;
  imageLimit: number;
  lang: LangCode;
  t: (key: string) => string;
  onClose: () => void;
  onSignOut: () => void;
  onLanguageChange?: (lang: LangCode) => void;
  onChangeName?: (name: string) => Promise<unknown> | unknown;
  onSync: () => void;
  onOpenPlan: () => void;
  onOpenAppearance: () => void;
  onReset: () => void;
  onSignIn?: () => void;
}

const languages: Record<LangCode, string> = {
  ru: "Русский", en: "English", es: "Español", fr: "Français", ar: "العربية",
};
const copy = {
  ru: {
    title: "Настройки аккаунта", editName: "Изменить имя", currentPlan: "Текущий тариф",
    changePlan: "Сменить тариф", imageQuota: "Лимит генераций изображений",
    studioLimit: "Студийный лимит — 4 изображения в час. Когда он закончится, можно продолжить в обычном режиме.",
    studioUnknown: "Точный остаток уточняется при генерации.",
    dailyLimit: "Дневной лимит — 5 изображений. Чат и поиск доступны без ограничений.",
    localCount: "Оценка остатка на этом устройстве", support: "Поддержка",
    invalidName: "Введите имя от 1 до 80 символов.", editError: "Не удалось изменить имя. Попробуйте ещё раз.",
  },
  en: {
    title: "Account settings", editName: "Change name", currentPlan: "Current plan",
    changePlan: "Change plan", imageQuota: "Image generation allowance",
    studioLimit: "Studio allowance is 4 images per hour. When it runs out, standard mode remains available.",
    studioUnknown: "The exact remaining allowance is checked during generation.",
    dailyLimit: "Daily allowance is 5 images. Chat and search remain unlimited.",
    localCount: "Estimated allowance remaining on this device", support: "Support",
    invalidName: "Enter a name between 1 and 80 characters.", editError: "Could not change your name. Try again.",
  },
  es: {
    title: "Configuración de cuenta", editName: "Cambiar nombre", currentPlan: "Plan actual",
    changePlan: "Cambiar plan", imageQuota: "Límite de generación de imágenes",
    studioLimit: "El límite de estudio es de 4 imágenes por hora. Después, el modo estándar sigue disponible.",
    studioUnknown: "El saldo exacto se comprueba al generar imágenes.",
    dailyLimit: "El límite diario es de 5 imágenes. El chat y la búsqueda siguen siendo ilimitados.",
    localCount: "Estimación del saldo en este dispositivo", support: "Soporte",
    invalidName: "Introduce un nombre de 1 a 80 caracteres.", editError: "No se pudo cambiar el nombre. Inténtalo otra vez.",
  },
  fr: {
    title: "Paramètres du compte", editName: "Modifier le nom", currentPlan: "Forfait actuel",
    changePlan: "Changer de forfait", imageQuota: "Quota de génération d’images",
    studioLimit: "Le mode Studio permet 4 images par heure. Le mode standard reste disponible une fois ce quota atteint.",
    studioUnknown: "Le quota restant exact est vérifié lors de la génération.",
    dailyLimit: "Le quota quotidien est de 5 images. Le chat et la recherche restent illimités.",
    localCount: "Estimation du quota restant sur cet appareil", support: "Assistance",
    invalidName: "Saisissez un nom de 1 à 80 caractères.", editError: "Impossible de modifier le nom. Réessayez.",
  },
  ar: {
    title: "إعدادات الحساب", editName: "تغيير الاسم", currentPlan: "الخطة الحالية",
    changePlan: "تغيير الخطة", imageQuota: "حد توليد الصور",
    studioLimit: "حد وضع الاستوديو 4 صور في الساعة. يظل الوضع العادي متاحًا بعد بلوغ الحد.",
    studioUnknown: "يُتحقق من العدد المتبقي عند التوليد.",
    dailyLimit: "الحد اليومي 5 صور. تبقى المحادثة والبحث دون حدود.",
    localCount: "تقدير الرصيد المتبقي على هذا الجهاز", support: "الدعم",
    invalidName: "أدخل اسمًا من 1 إلى 80 حرفًا.", editError: "تعذر تغيير الاسم. حاول مجددًا.",
  },
};

function AccountRow({ icon: Icon, label, onClick, expanded, controls }: {
  icon: LucideIcon; label: string; onClick: () => void;
  expanded?: boolean; controls?: string;
}) {
  return (
    <button className="ig-account-ref-row" type="button" onClick={onClick}
      aria-expanded={expanded} aria-controls={controls}>
      <Icon aria-hidden="true" size={20} />
      <span>{label}</span>
      <ChevronRight className="ig-account-ref-chevron" aria-hidden="true" size={18} />
    </button>
  );
}

function AccountAvatar({ name, photoUrl }: { name: string; photoUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
  return (
    <div className="ig-account-ref-avatar" aria-hidden="true">
      {/* Only an actual authenticated provider avatar may be displayed. No sample portrait. */}
      {!failed && photoUrl
        ? <img src={photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : initials || <UserRound size={36} />}
    </div>
  );
}

function Disclosure({ children, id }: { children: ReactNode; id: string }) {
  return <div id={id} className="ig-account-ref-disclosure">{children}</div>;
}

export function AccountSettingsScreen({
  user, isGuest, canEditName, photoUrl, subscription, isCloudAccount, sync, syncing,
  imageUsage, imageLimit, lang, t, onClose, onSignOut, onLanguageChange,
  onChangeName, onSync, onOpenPlan, onOpenAppearance, onReset, onSignIn,
}: AccountSettingsScreenProps) {
  const [copiedId,setCopiedId]=useState("");
  const ownerIdentity=useOwnerIdentity(user.id,!isGuest&&isCloudAccount);
  const ownerProfile=ownerIdentity.profile;
  const ownerStyle=ownerProfile?{"--owner-profile-accent":ownerProfile.color,"--ar-accent":"#d58b8e","--ar-button":"#a74c50","--ar-on-accent":"#fff"} as CSSProperties:undefined;
  const c = copy[lang] || copy.en;
  const [expanded, setExpanded] = useState<"name" | "sync" | "capabilities" | null>(null);
  const [name, setName] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState("");
  const nameInput = useRef<HTMLInputElement | null>(null);
  const id = useId();
  const isPaid = subscription.isPro || subscription.isUltra;
  const plan = subscription.isUltra ? "IGseek Ultra" : isPaid ? "IGseek Pro" : "IGseek Free";
  // The actual paid-image usage is server-reserved per request and not exposed by
  // a client entitlement endpoint. Never invent a remaining count for Pro/Ultra.
  const limit = isPaid ? 4 : Math.max(0, Math.min(20, imageLimit));
  const remaining = isPaid ? null : Math.max(0, limit - Math.max(0, Math.min(limit, imageUsage)));
  const memberSince = Number.isFinite(Date.parse(user.since)) && !isGuest
    ? new Date(user.since).toLocaleDateString(localeFor(lang), { year: "numeric", month: "long" })
    : null;
  const syncStatus = sync.status === "synced" ? t("Cloud sync complete")
    : sync.status === "syncing" ? t("Syncing…")
    : sync.status === "error" ? t("Cloud sync failed")
    : sync.status === "offline" ? t("Offline")
    : t("Cloud sync");
  const isSyncing = syncing || sync.status === "syncing";
  const toggle = (key: NonNullable<typeof expanded>) => setExpanded((old) => old === key ? null : key);
  const submitName = async (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || clean.length > 80) { setNameError(c.invalidName); return; }
    if (!canEditName || !onChangeName || savingName) return;
    if (clean === user.name) { setExpanded(null); return; }
    setSavingName(true);
    setNameError("");
    try {
      await onChangeName(clean);
      setExpanded(null);
    } catch { setNameError(c.editError); }
    finally { setSavingName(false); }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Content className="ig-account-ref" data-owner-profile={ownerProfile?"true":undefined} style={ownerStyle} aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>(".seek-shell [data-workspace-menu]")?.focus({ preventScroll: true });
          }}>
          <div className="ig-account-ref-container" data-testid="account-redesign">
            <header className="ig-account-ref-header">
              <button type="button" className="ig-account-ref-brand" aria-label={t("Back") + " · IGseek AI"} onClick={onClose}>
                <IgseekMark /><span>IGseek AI</span>
              </button>
              <div className="ig-account-ref-header-actions">
                {onLanguageChange && <label className="ig-account-ref-language">
                  <Globe size={18} aria-hidden="true" />
                  <span aria-hidden="true">{lang.toUpperCase()}</span>
                  <select value={lang} aria-label={t("Language")} onChange={(e) => onLanguageChange(e.target.value as LangCode)}>
                    {(Object.keys(languages) as LangCode[]).map((code) => <option key={code} value={code}>{languages[code]}</option>)}
                  </select>
                </label>}
                <button className="ig-account-ref-primary" type="button" onClick={onSignOut}>
                  <span>{lang === "ru" ? "Выйти" : t("Sign out")}</span><LogOut size={20} aria-hidden="true" />
                </button>
              </div>
            </header>
            {ownerProfile&&<OwnerMainProfile key={user.id} profile={ownerProfile} email={user.email}
              entry={<OwnerAccountEntry ownerId={user.id} identity={ownerIdentity} integrated/>}/>}
            <div className="ig-account-ref-grid">
              <section className="ig-account-ref-details" aria-labelledby={id + "-title"}>
                {!ownerProfile&&<div className="ig-account-ref-identity">
                  <AccountAvatar key={photoUrl || user.id} name={user.name} photoUrl={photoUrl} />
                  <div className="ig-account-ref-identity-text">
                    <div className="ig-account-ref-name" data-long={Array.from(user.name).length > 12} dir="auto">{user.name || t("Guest")}</div>
                    <p dir="auto">{user.email || t("Guest")}</p>
                  </div>
                </div>}
                {!ownerProfile&&!isGuest&&isCloudAccount&&<OwnerAccountEntry key={user.id} ownerId={user.id} identity={ownerIdentity} fallback={<CreatorAccountEntry ownerId={user.id}/>}/>}
                <Dialog.Title id={id + "-title"}>{c.title}</Dialog.Title>
                <div className="ig-account-ref-rows">
                  {canEditName && onChangeName && <>
                    <AccountRow icon={UserRound} label={c.editName} expanded={expanded === "name"} controls={id + "-name"}
                      onClick={() => {
                        setName(user.name); setNameError(""); toggle("name");
                        if (expanded !== "name") requestAnimationFrame(() => nameInput.current?.focus());
                      }} />
                    {expanded === "name" && <Disclosure id={id + "-name"}>
                      <form onSubmit={submitName} className="ig-account-ref-edit">
                        <label htmlFor={id + "-name-input"}>{t("Name")}</label>
                        <input id={id + "-name-input"} ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
                          required disabled={savingName} autoComplete="nickname" dir="auto" />
                        {nameError && <p role="alert">{nameError}</p>}
                        <div>
                          <button type="button" onClick={() => setExpanded(null)} disabled={savingName}>{t("Cancel")}</button>
                          <button type="submit" className="ig-account-ref-primary" disabled={savingName || !name.trim()}>{t("Save")}</button>
                        </div>
                      </form>
                    </Disclosure>}
                  </>}
                  {isGuest && onSignIn && <AccountRow icon={UserRound} label={t("Sign in")} onClick={onSignIn} />}
                  <AccountRow icon={Cloud} label={t("Cloud sync")} expanded={expanded === "sync"} controls={id + "-sync"} onClick={() => toggle("sync")} />
                  {expanded === "sync" && <Disclosure id={id + "-sync"}>
                    {isCloudAccount ? <>
                      <div className="ig-account-ref-sync-head">
                        <span role="status">{syncStatus}</span>
                        <button className="ig-account-ref-secondary" type="button" disabled={isSyncing} onClick={onSync}>
                          <RefreshCw className={isSyncing ? "ig-account-ref-spinner" : ""} size={16} aria-hidden="true" />
                          {isSyncing ? t("Syncing…") : t("Sync now")}
                        </button>
                      </div>
                      <dl className="ig-account-ref-sync-stats">
                        {([
                          ["Projects", sync.counts.projects], ["Chats", sync.counts.chats],
                          ["Library", sync.counts.library], ["Memory", sync.counts.memories],
                        ] as const).map(([label, count]) => <div key={label}><dt>{t(label)}</dt><dd>{count}</dd></div>)}
                      </dl>
                      {sync.lastSyncedAt && <p>{t("Last synced")}: {new Date(sync.lastSyncedAt).toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" })}</p>}
                    </> : <p>{t("Sign in with Firebase to sync Projects, Library, Memory, and Chats across devices.")}</p>}
                  </Disclosure>}
                  <AccountRow icon={Sparkles} label={t("Account capabilities")} expanded={expanded === "capabilities"} controls={id + "-caps"} onClick={() => toggle("capabilities")} />
                  {expanded === "capabilities" && <Disclosure id={id + "-caps"}>
                    <ul>{["Multi-model AI chat and reasoning", "Specialized agents and experts", "Code generation and interactive artifacts", "Semantic memory and web search"].map((item) =>
                      <li key={item}><Check size={16} aria-hidden="true" />{t(item)}</li>)}</ul>
                  </Disclosure>}
                  <AccountRow icon={Palette} label={t("Interface")} onClick={onOpenAppearance} />
                  <AccountRow icon={ShieldCheck} label={t("Reset app data")} onClick={onReset} />
                </div>
                {!isGuest && <footer className="ig-account-ref-member">
                  <button type="button" className="select-text break-all text-start" title={lang==="ru"?"Скопировать ID":"Copy ID"}
                    onClick={()=>void navigator.clipboard?.writeText(user.id).then(()=>setCopiedId(user.id)).catch(()=>{})}>
                    ID <bdi>{user.id}</bdi> · {copiedId===user.id?(lang==="ru"?"Скопировано":"Copied"):(lang==="ru"?"Копировать":"Copy")}
                  </button>
                  {memberSince && <span>{t("Member since")} {memberSince}</span>}
                </footer>}
              </section>
              <section className="ig-account-ref-right" aria-label={t("Subscription")}>
                <div className="ig-account-ref-plan">
                  <img className="ig-account-ref-knot" src="/redesign/hero-knot.webp" alt="" aria-hidden="true" />
                  <div>
                    <h2>{plan}</h2>
                    <p>{c.currentPlan}{isPaid && subscription.expiresAt && !isLifetimeTerm(subscription)
                      ? " · " + new Date(subscription.expiresAt).toLocaleDateString(localeFor(lang), { day: "numeric", month: "short", year: "numeric" })
                      : ""}</p>
                  </div>
                  <button type="button" className="ig-account-ref-primary" onClick={onOpenPlan}>
                    {c.changePlan}<ArrowUpRight size={19} aria-hidden="true" />
                  </button>
                </div>
                <section className="ig-account-ref-quota" aria-labelledby={id + "-quota"}>
                  <h2 id={id + "-quota"}><ImageIcon size={28} aria-hidden="true" /><span>{c.imageQuota}</span></h2>
                  <div className="ig-account-ref-meter" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${limit || 1},minmax(0,1fr))` }}>
                    {Array.from({ length: limit }, (_, index) => <span key={index} data-filled={remaining !== null && index < remaining} />)}
                  </div>
                  <p>{isPaid ? c.studioLimit : c.dailyLimit}</p>
                  <p className="ig-account-ref-quota-status">
                    {remaining === null ? c.studioUnknown : `${c.localCount}: ${remaining}/${limit}`}
                  </p>
                </section>
              </section>
            </div>
            <footer className="ig-account-ref-footer">
              <span>© {new Date().getFullYear()} IGseek AI</span>
              <a href="https://t.me/SMIling_O_O" target="_blank" rel="noopener noreferrer">
                <Headphones size={22} aria-hidden="true" /><span>{c.support}</span><ArrowUpRight size={19} aria-hidden="true" />
              </a>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
