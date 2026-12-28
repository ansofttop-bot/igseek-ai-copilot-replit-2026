import { useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight,
  Camera,
  ChevronRight,
  Headphones,
  Image as Picture,
  LockKeyhole,
  Mail,
  ReceiptText,
  UserRound,
  X,
} from "lucide-react";
import { verifyBeforeUpdateEmail } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { firebaseClient, formatAuthError } from "@/lib/firebase-service";
import { localeFor, useLang, useT, type LangCode } from "@/lib/i18n";
import { usePromptLimits } from "@/lib/prompt-limits";
import {
  getStoredSubscriptionProof,
  type ClientSubscriptionState,
  type ClientSubscriptionPlan,
} from "@/lib/subscription-client";
import { Plans, planNames, supportUrl } from "./Plans";
import { Ribbon, SiteHeader, useSiteText } from "./SiteHeader";

interface AccountProps {
  user: { id: string; name: string; email: string; avatar?: string };
  subscription: ClientSubscriptionState;
  close: () => void;
  advanced: () => void;
  signOut: () => void;
  update: (profile: { name?: string; avatar?: string }) => void | Promise<void>;
  onLanguage?: (code: LangCode) => void;
  activate: (plan: "pro" | "ultra") => void;
}

type Usage = { kind: "pro" | "free"; used: number; limit: number };
function ImageUsage({ uid, paid }: { uid: string; paid: boolean }) {
  const s = useSiteText();
  const t = useT();
  const { usage, limits } = usePromptLimits(uid);
  const local = uid.startsWith("local_");
  const [remote, setRemote] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (local) return;
    let active = true;
    let abort: AbortController | undefined;
    async function refresh() {
      if (document.hidden) return;
      abort?.abort();
      const controller = (abort = new AbortController());
      const timer = window.setTimeout(() => controller.abort(), 12000);
      try {
        const owner = auth.currentUser;
        if (!owner || owner.uid !== uid) throw Error();
        const token = await owner.getIdToken();
        if (auth.currentUser !== owner || !active) return;
        const proof = getStoredSubscriptionProof(uid);
        const res = await fetch("/api/subscription?usage=images", {
          cache: "no-store",
          signal: controller.signal,
          headers: { Authorization: "Bearer " + token, ...(proof ? { "X-IGseek-Sub-Proof": proof } : {}) },
        });
        if (!res.ok) throw Error();
        const data: Usage = await res.json();
        if (
          data.kind !== (paid ? "pro" : "free") ||
          !Number.isInteger(data.used) ||
          data.used < 0 ||
          !Number.isInteger(data.limit) ||
          data.limit < 1 ||
          data.limit > 100
        )
          throw Error();
        if (active && abort === controller && owner === auth.currentUser) {
          setRemote(data);
          setFailed(false);
        }
      } catch {
        if (active && abort === controller) {
          setRemote(null);
          setFailed(true);
        }
      } finally {
        window.clearTimeout(timer);
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      abort?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [uid, paid, local]);
  const data = local && !paid ? { limit: limits.image, used: usage.image } : remote;
  const total = data?.limit ?? 0;
  const left = Math.max(0, total - (data?.used ?? 0));
  const images = left === 1 ? "генерация" : left >= 2 && left <= 4 ? "генерации" : "генераций";
  return (
    <article className="account-quota">
      <h2>
        <Picture size={27} />
        {data
          ? s(
              `${left === 1 ? "Осталась" : "Осталось"} ${left} ${images} из ${total}`,
              `${left} of ${total} images left`,
              `Quedan ${left} de ${total} imágenes`,
              `${left} images sur ${total} restantes`,
              `متبقي ${left} من ${total} صور`,
            )
          : t("Image generation")}
      </h2>
      {data && (
        <div className="account-meter" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <i key={i} data-filled={i < left} />
          ))}
        </div>
      )}
      <p>
        {!data
          ? failed || local
            ? s(
                "Лимит пока недоступен. Проверьте подключение к аккаунту.",
                "Usage is unavailable. Check your connection.",
                "No hay datos de uso. Revisa la conexión.",
                "Utilisation indisponible. Vérifiez la connexion.",
                "تعذر جلب الاستخدام. تحقق من الاتصال.",
              )
            : t("Loading…")
          : paid
            ? s(
                `Студийный лимит — ${total} изображения в час. Когда он закончится, можно продолжить в обычном режиме.`,
                "After the hourly studio limit, you can continue in standard mode.",
                "Tras alcanzar el límite por hora, puedes continuar en modo normal.",
                "Après la limite horaire du studio, continuez en mode standard.",
                "بعد بلوغ حد الاستوديو يمكنك المتابعة بالوضع العادي.",
              )
            : s(
                `На тарифе Free доступно ${total} генераций изображений в сутки.`,
                `Your Free plan includes ${total} images per day.`,
                `Free incluye ${total} imágenes al día.`,
                `Free inclut ${total} images par jour.`,
                `تتضمن خطة Free عدد ${total} صور يوميًا.`,
              )}
      </p>
    </article>
  );
}

async function avatarData(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) throw Error();
  const photo = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 224;
  const side = Math.min(photo.width, photo.height);
  canvas
    .getContext("2d")!
    .drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, 224, 224);
  photo.close();
  return canvas.toDataURL("image/jpeg", 0.88);
}

export function AccountPage({
  user,
  subscription,
  close,
  advanced,
  signOut,
  update,
  onLanguage,
  activate,
}: AccountProps) {
  const s = useSiteText();
  const lang = useLang();
  const t = useT();
  const local = user.id.startsWith("local_");
  const owner = auth.currentUser?.uid === user.id ? auth.currentUser : null;
  const photo = user.avatar || owner?.photoURL;
  const plan: ClientSubscriptionPlan = subscription.isUltra ? "ultra" : subscription.isPro ? "pro" : "free";
  const support = s("Поддержка", "Support", "Soporte", "Assistance", "الدعم");
  const [plans, setPlans] = useState(false);
  const actions = {
    name: [UserRound, s("Изменить имя", "Change name", "Cambiar nombre", "Modifier le nom", "تعديل الاسم")],
    email: [
      Mail,
      s("Сменить почту", "Change email", "Cambiar correo", "Changer d’adresse e-mail", "تغيير البريد"),
    ],
    password: [
      LockKeyhole,
      s(
        "Сменить пароль",
        "Change password",
        "Cambiar contraseña",
        "Changer de mot de passe",
        "تغيير كلمة المرور",
      ),
    ],
    history: [
      ReceiptText,
      s(
        "История платежей",
        "Payment history",
        "Historial de pagos",
        "Historique des paiements",
        "سجل المدفوعات",
      ),
    ],
    photo: [Camera, s("Изменить фото", "Change photo", "Cambiar foto", "Changer la photo", "تغيير الصورة")],
  } as const;
  type Action = keyof typeof actions;
  const [action, setAction] = useState<Action | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function open(key: Action) {
    setError("");
    setResult("");
    setAction(key);
    setValue(key === "name" ? user.name : "");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (action === "photo") {
        const avatar = await avatarData(form.get("photo") as File);
        if (active.current) await update({ avatar });
        setAction(null);
      } else if (action === "name") {
        if (!value.trim()) return;
        await update({ name: value.trim() });
        setAction(null);
      } else if (action === "email" || action === "password") {
        if (local && action === "password") {
          const r = await firebaseClient.auth.updateUser({ password: value });
          if (r.error) throw r.error;
          setAction(null);
          return;
        }
        if (!owner || owner !== auth.currentUser) throw { code: "auth/requires-recent-login" };
        if (action === "email") {
          await verifyBeforeUpdateEmail(owner, value.trim());
          setResult(
            s(
              "Подтвердите новый адрес по ссылке из письма.",
              "Check your new inbox for a verification link.",
              "Verifica la nueva dirección desde tu correo.",
              "Confirmez votre nouvelle adresse par e-mail.",
              "تحقق من عنوان البريد الجديد عبر الرابط.",
            ),
          );
        } else {
          const r = await firebaseClient.auth.resetPasswordForEmail(user.email);
          if (r.error) throw r.error;
          setResult(t("Password reset link sent to your email."));
        }
      }
    } catch (e: any) {
      setError(
        action === "photo"
          ? s(
              "Не удалось сохранить фото. Выберите JPG, PNG или WebP до 10 МБ.",
              "Use a JPG, PNG or WebP under 10 MB.",
              "Usa JPG, PNG o WebP de hasta 10 MB.",
              "JPG, PNG ou WebP de 10 Mo maximum.",
              "اختر صورة حتى 10 ميغابايت.",
            )
          : e?.code === "auth/requires-recent-login"
            ? s(
                "Войдите в аккаунт заново и повторите попытку.",
                "Sign in again and retry.",
                "Vuelve a iniciar sesión.",
                "Reconnectez-vous.",
                "سجل الدخول مجددًا.",
              )
            : formatAuthError(e, lang),
      );
    } finally {
      setBusy(false);
    }
  }
  const exit = () => (plans ? setPlans(false) : close());
  const supportLink = (
    <a target="_blank" rel="noopener noreferrer" href={supportUrl}>
      <Headphones size={21} />
      {support}
      <ArrowUpRight size={22} />
    </a>
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) exit();
      }}
    >
      <Dialog.Portal>
        <Dialog.Content className="ig-site site-account" aria-describedby={undefined} key={String(plans)}>
          <Dialog.Title className="sr-only">{t("Account")}</Dialog.Title>
          <SiteHeader
            page="account"
            close={exit}
            signOut={signOut}
            onLanguage={onLanguage}
            onAdvanced={advanced}
          />
          <div className="site-content">
            {plans ? (
              <>
                <button type="button" className="account-back" onClick={exit}>
                  {t("Back")}
                </button>
                <Plans current={plan} select={(next) => (next === "free" ? close() : activate(next))} />
              </>
            ) : (
              <>
                <div className="site-account-main">
                  <section className="account-identity">
                    <div>
                      <button
                        className="account-photo"
                        onClick={() => open("photo")}
                        aria-label={actions.photo[1]}
                      >
                        {photo ? (
                          <img src={photo} alt="" referrerPolicy="no-referrer" />
                        ) : (
                          user.name.trim().slice(0, 1).toUpperCase()
                        )}
                        <span>
                          <Camera size={17} />
                        </span>
                      </button>
                      <div>
                        <h1 dir="auto">{user.name}</h1>
                        <p dir="auto">{user.email}</p>
                      </div>
                    </div>
                    <h2>
                      {s(
                        "Настройки аккаунта",
                        "Account settings",
                        "Ajustes de cuenta",
                        "Paramètres du compte",
                        "إعدادات الحساب",
                      )}
                    </h2>
                    {(["name", "email", "password", "history"] as const).map((key) => {
                      const [Icon, label] = actions[key];
                      return (
                        <button key={key} type="button" onClick={() => open(key)}>
                          <Icon size={21} />
                          {label}
                          <ChevronRight size={21} />
                        </button>
                      );
                    })}
                    <small dir="ltr">ID　{user.id}</small>
                  </section>
                  <article className="account-plan">
                    <Ribbon />
                    <h2>{planNames[plan]}</h2>
                    <p>
                      {s("Текущий тариф", "Current plan", "Plan actual", "Offre actuelle", "الخطة الحالية")}
                      {plan === "free"
                        ? " · 0 ₽"
                        : subscription.expiresAt
                          ? " · " + new Date(subscription.expiresAt).toLocaleDateString(localeFor(lang))
                          : ""}
                    </p>
                    <button type="button" className="site-pill" onClick={() => setPlans(true)}>
                      {s("Сменить тариф", "Change plan", "Cambiar plan", "Changer d’offre", "تغيير الخطة")}
                      <ArrowUpRight size={21} />
                    </button>
                  </article>
                  <ImageUsage key={user.id + plan} uid={user.id} paid={plan !== "free"} />
                </div>
                <footer>
                  © {new Date().getFullYear()} IGseek AI{supportLink}
                </footer>
              </>
            )}
          </div>
          <Dialog.Root
            open={!!action}
            onOpenChange={(v) => {
              if (!v && !busy) setAction(null);
            }}
          >
            {action && (
              <Dialog.Portal>
                <Dialog.Overlay className="site-shade" />
                <Dialog.Content className="site-dialog" aria-describedby={undefined}>
                  <Dialog.Title>{actions[action][1]}</Dialog.Title>
                  <Dialog.Close disabled={busy} aria-label={t("Close")}>
                    <X />
                  </Dialog.Close>
                  {action === "history" ? (
                    <>
                      <p>
                        {planNames[plan]}
                        {subscription.startedAt &&
                          " · " + new Date(subscription.startedAt).toLocaleDateString(localeFor(lang))}
                      </p>
                      <p>
                        {s(
                          "Данные о платежах доступны через поддержку.",
                          "Contact support for payment records.",
                          "Consulta los pagos con soporte.",
                          "Contactez l’assistance pour vos paiements.",
                          "تواصل مع الدعم لمعرفة سجل المدفوعات.",
                        )}
                      </p>
                      {supportLink}
                    </>
                  ) : action === "email" && local ? (
                    <p>
                      {s(
                        "Смена почты доступна только для облачного аккаунта.",
                        "Email changes require a cloud account.",
                        "Se requiere una cuenta en la nube.",
                        "Un compte cloud est requis.",
                        "يتطلب حسابًا سحابيًا.",
                      )}
                    </p>
                  ) : result ? (
                    <p role="status">{result}</p>
                  ) : (
                    <form onSubmit={submit}>
                      {action === "photo" ? (
                        <input
                          type="file"
                          name="photo"
                          required
                          accept="image/png,image/jpeg,image/webp"
                          aria-label={actions.photo[1]}
                        />
                      ) : action === "password" && !local ? (
                        <p>{user.email}</p>
                      ) : (
                        <label>
                          {action === "name" ? t("Name") : action === "password" ? t("Password") : "Email"}
                          <span className="site-input">
                            <input
                              type={action === "name" ? "text" : action}
                              value={value}
                              maxLength={action === "name" ? 60 : 254}
                              minLength={action === "password" ? 6 : 1}
                              required
                              autoComplete={action === "password" ? "new-password" : action}
                              onChange={(e) => setValue(e.target.value)}
                            />
                          </span>
                        </label>
                      )}
                      {error && <p role="alert">{error}</p>}
                      <button
                        type="submit"
                        className="site-pill"
                        disabled={busy || (action === "name" && !value.trim())}
                      >
                        {busy
                          ? t("Loading…")
                          : action === "email" || (action === "password" && !local)
                            ? t("Send link")
                            : t("Save")}
                      </button>
                    </form>
                  )}
                </Dialog.Content>
              </Dialog.Portal>
            )}
          </Dialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
