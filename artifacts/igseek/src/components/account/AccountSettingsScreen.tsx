import { useId, useRef, useState, type FormEvent, type ReactNode, type CSSProperties } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight, Check, ChevronRight, Cloud, Globe, Headphones,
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
import {OriginLabEntry} from "./OriginLabEntry";

interface AccountSettingsScreenProps {
  user: { id: string; name: string; email: string; since: string };
  isGuest: boolean;
  canEditName: boolean;
  photoUrl?: string | null;
  subscription: ClientSubscriptionState;
  isCloudAccount: boolean;
  sync: CloudSyncState;
  syncing: boolean;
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
    changePlan: "Сменить тариф",
    support: "Поддержка",
    invalidName: "Введите имя от 1 до 80 символов.", editError: "Не удалось изменить имя. Попробуйте ещё раз.",
  },
  en: {
    title: "Account settings", editName: "Change name", currentPlan: "Current plan",
    changePlan: "Change plan",
    support: "Support",
    invalidName: "Enter a name between 1 and 80 characters.", editError: "Could not change your name. Try again.",
  },
  es: {
    title: "Configuración de cuenta", editName: "Cambiar nombre", currentPlan: "Plan actual",
    changePlan: "Cambiar plan",
    support: "Soporte",
    invalidName: "Introduce un nombre de 1 a 80 caracteres.", editError: "No se pudo cambiar el nombre. Inténtalo otra vez.",
  },
  fr: {
    title: "Paramètres du compte", editName: "Modifier le nom", currentPlan: "Forfait actuel",
    changePlan: "Changer de forfait",
    support: "Assistance",
    invalidName: "Saisissez un nom de 1 à 80 caractères.", editError: "Impossible de modifier le nom. Réessayez.",
  },
  ar: {
    title: "إعدادات الحساب", editName: "تغيير الاسم", currentPlan: "الخطة الحالية",
    changePlan: "تغيير الخطة",
    support: "الدعم",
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
  lang, t, onClose, onSignOut, onLanguageChange,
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
                  {!isGuest&&isCloudAccount&&<OriginLabEntry key={user.id} uid={user.id} lang={lang}/>}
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
