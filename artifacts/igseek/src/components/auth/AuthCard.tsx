import { Ribbon, SiteHeader, useSiteText } from "../landing/SiteHeader";
import { useEffect, useId, useState } from "react";
import { X, Mail, LockKeyhole, Eye, EyeOff, Loader2, ArrowRight, Check } from "lucide-react";
import { firebaseClient, formatAuthError, isEmbeddedWebView } from "@/lib/firebase-service";
import { readStoredLang, useLang, useT } from "@/lib/i18n";
import { ACCENT_PRESETS, applyAccent, getStoredTheme, type AccentId } from "@/lib/theme";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import { LegalDocModal, type LegalDocType } from "@/components/auth/LegalDocModal";

interface AuthCardProps {
  onSuccess?: () => void | Promise<unknown>;
  onModeChange?: (mode: "signup" | "signin") => void;
  defaultMode?: "signin" | "signup";
  className?: string;
  isModal?: boolean;
  onClose?: () => void;
}

export function AuthScreen(props: AuthCardProps) {
  return (
    <main className="ig-site site-auth">
      <SiteHeader page="auth" />
      <section className="site-content site-access">
        <AuthCard {...props} />
        <Ribbon />
      </section>
    </main>
  );
}

export function AuthCard({
  onSuccess,
  onModeChange,
  defaultMode = "signin",
  className = "",
  isModal = false,
  onClose,
}: AuthCardProps) {
  const t = useT();
  const fieldId = useId();
  const lang = useLang();

  const [isApkWebView, setIsApkWebView] = useState<boolean>(() => isEmbeddedWebView());
  const [mode, setMode] = useState<"signin" | "signup">(defaultMode);
  const [signupStep, setSignupStep] = useState<"credentials" | "accent">("credentials");
  const [selectedAccent, setSelectedAccent] = useState<AccentId | null>(null);
  const s = useSiteText();
  const [isForgot, setIsForgot] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState<null | "form" | "google">(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);

  const [legalDoc, setLegalDoc] = useState<{
    type: LegalDocType;
    title: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    if (isEmbeddedWebView()) {
      setIsApkWebView(true);
    }
  }, []);

  const signupConsentsAccepted = acceptedTerms && acceptedPrivacy;

  const handleGoogleAuth = async () => {
    setError(null);
    setSuccessMessage(null);
    setLoading("google");
    try {
      const res = await firebaseClient.auth.signInWithGoogle();
      if (res.error) throw res.error;
      try {
        window.localStorage.removeItem("igseek:guest_account");
        window.localStorage.setItem("igseek:has_logged_in", "1");
      } catch {}
      await Promise.race([
        Promise.resolve(onSuccess?.()),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch (err: any) {
      setError(formatAuthError(err, lang));
    } finally {
      setLoading(null);
    }
  };

  const handleCompleteSignup = async () => {
    if (!signupConsentsAccepted) {
      setError(t("You must accept the User Agreement and Privacy Policy to register."));
      return;
    }
    if (!confirmPassword || password !== confirmPassword) {
      setError(t("Passwords do not match. Please check your input."));
      return;
    }
    if (!selectedAccent) {
      setError(t("Please choose an accent color to continue."));
      return;
    }

    setError(null);
    setLoading("form");
    try {
      applyAccent(selectedAccent, getStoredTheme());
      const res = await firebaseClient.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            display_name: email.trim().split("@")[0],
            accent: selectedAccent,
            theme: getStoredTheme(),
            lang: readStoredLang(),
            needs_accent_onboarding: false,
          },
        },
      });
      if (res.error) {
        throw res.error;
      }
      try {
        const newUid = (res as any)?.data?.user?.id || "";
        window.localStorage.removeItem("igseek:guest_account");
        window.localStorage.setItem("igseek:has_logged_in", "1");
        window.localStorage.setItem("igseek:just_registered_uid", newUid || "1");
        window.dispatchEvent(new CustomEvent("igseek:registration-pro-offer", { detail: { uid: newUid } }));
      } catch {}
      await Promise.race([
        Promise.resolve(onSuccess?.()),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch (err: any) {
      setSignupStep("credentials");
      setError(formatAuthError(err, lang));
    } finally {
      setLoading(null);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (isForgot) {
      if (!email.trim() || !email.includes("@")) {
        setError(t("Please enter a valid email address."));
        return;
      }
      setLoading("form");
      try {
        const res = await firebaseClient.auth.resetPasswordForEmail(email.trim());
        if (res.error) throw res.error;
        setSuccessMessage(t("Password reset link sent to your email."));
      } catch (err: any) {
        setError(formatAuthError(err, lang));
      } finally {
        setLoading(null);
      }
      return;
    }

    if (mode === "signup" && signupStep === "accent") {
      await handleCompleteSignup();
      return;
    }

    if (!email.trim() || !email.includes("@")) {
      setError(t("Please enter a valid email address."));
      return;
    }

    if (!password) {
      setError(t("Please enter your password."));
      return;
    }

    if (password.length < 6) {
      setError(t("Password must be at least 6 characters long."));
      return;
    }

    if (mode === "signup") {
      setSignupStep("accent");
      return;
    }

    setLoading("form");
    try {
      const res = await firebaseClient.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (res.error) {
        throw res.error;
      }
      try {
        window.localStorage.removeItem("igseek:guest_account");
        window.localStorage.setItem("igseek:has_logged_in", "1");
      } catch {}
      await Promise.race([
        Promise.resolve(onSuccess?.()),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch (err: any) {
      setError(formatAuthError(err, lang));
    } finally {
      setLoading(null);
    }
  };

  const signup = mode === "signup";
  const finish = signup && signupStep === "accent";
  const switchMode = (next: typeof mode, forgot = false) => {
    if (next !== mode) onModeChange?.(next);
    setMode(next);
    setIsForgot(forgot);
    setSignupStep("credentials");
    setError(null);
    setSuccessMessage(null);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setAcceptedTerms(false);
    setAcceptedPrivacy(false);
  };
  const secret = finish ? showConfirmPassword : showPassword;
  const toggle = finish ? setShowConfirmPassword : setShowPassword;
  const title = isForgot
    ? t("Reset password")
    : finish
      ? t("Complete registration")
      : signup
        ? t("Register")
        : s(
            "Вход в IGseek AI",
            "Sign in to IGseek AI",
            "Entrar en IGseek AI",
            "Connexion à IGseek AI",
            "تسجيل الدخول إلى IGseek AI",
          );
  const documentLink = (type: "privacy" | "terms") => {
    const url = type === "privacy" ? PRIVACY_POLICY_URL : USER_AGREEMENT_URL;
    const label = t(type === "privacy" ? "Privacy Policy (consent)" : "User Agreement");
    return isApkWebView ? (
      <button type="button" onClick={() => setLegalDoc({ type, title: label, url })}>
        {label}
      </button>
    ) : (
      <a href={url} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    );
  };

  return (
    <div
      data-registration={signup ? signupStep : undefined}
      className={`site-form ${isModal ? "ig-site site-form-modal" : ""} ${className}`}
    >
      {isModal && (
        <button className="site-close" type="button" onClick={onClose} aria-label={t("Close")}>
          <X />
        </button>
      )}
      <h1>{title}</h1>
      {!isForgot && !finish && (
        <>
          <button
            className="site-pill site-google"
            type="button"
            onClick={handleGoogleAuth}
            disabled={!!loading}
          >
            {loading === "google" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <svg width="23" height="23" aria-hidden viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
            )}
            {t("Continue with Google")}
          </button>
          <div className="site-or">{t("or")}</div>
        </>
      )}
      <form onSubmit={handleFormSubmit}>
        {!finish && (
          <div>
            <label htmlFor={fieldId + "-email"}>
              {s("Электронная почта", "Email", "Correo electrónico", "Adresse e-mail", "البريد الإلكتروني")}
            </label>
            <div className="site-input">
              <Mail aria-hidden />
              <input
                id={fieldId + "-email"}
                type="email"
                name="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                required
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
        )}
        {!isForgot && (
          <div key={signupStep}>
            <label htmlFor={fieldId + "-password"}>{finish ? t("Confirm password") : t("Password")}</label>
            <div className="site-input">
              <LockKeyhole aria-hidden />
              <input
                id={fieldId + "-password"}
                name={finish ? "confirmation" : "password"}
                required
                minLength={6}
                type={secret ? "text" : "password"}
                autoComplete={signup ? "new-password" : "current-password"}
                placeholder={
                  signup
                    ? finish
                      ? t("Confirm password")
                      : s(
                          "Придумайте пароль",
                          "Create a password",
                          "Crea una contraseña",
                          "Choisissez un mot de passe",
                          "أنشئ كلمة المرور",
                        )
                    : "••••••••"
                }
                value={finish ? confirmPassword : password}
                onChange={(e) => (finish ? setConfirmPassword : setPassword)(e.target.value)}
              />
              <button
                type="button"
                onClick={() => toggle(!secret)}
                aria-label={t(secret ? "Hide password" : "Show password")}
              >
                {secret ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </div>
        )}
        {finish && (
          <>
            <fieldset>
              <legend>{t("Choose interface accent color")}</legend>
              <div className="site-swatches">
                {ACCENT_PRESETS.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    title={t(p.name)}
                    aria-label={t(p.name)}
                    style={{ background: p.swatch }}
                    aria-pressed={p.id === selectedAccent}
                    onClick={() => {
                      setSelectedAccent(p.id);
                      setError(null);
                    }}
                  >
                    {p.id === selectedAccent && <Check size={18} />}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="site-consents">
              <div>
                <label>
                  <input
                    type="checkbox"
                    required
                    checked={acceptedTerms}
                    aria-label={t("User Agreement")}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                  />{" "}
                  {t("I accept the")}
                </label>{" "}
                {documentLink("terms")}
              </div>
              <div>
                <label>
                  <input
                    type="checkbox"
                    required
                    checked={acceptedPrivacy}
                    aria-label={t("Privacy Policy")}
                    onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                  />{" "}
                  {t("I accept the")}
                </label>{" "}
                {documentLink("privacy")}
              </div>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {successMessage && <p role="status">{successMessage}</p>}
        <button className="site-pill site-submit" type="submit" disabled={!!loading}>
          {isForgot
            ? t("Send link")
            : finish
              ? t("Complete registration")
              : signup
                ? t("Create account")
                : t("Sign in")}
          {loading === "form" ? <Loader2 className="animate-spin" /> : <ArrowRight size={20} />}
        </button>
      </form>
      <div className="site-switch">
        {isForgot || finish ? (
          <button
            disabled={!!loading}
            onClick={() => {
              if (finish) {
                setSignupStep("credentials");
                setError(null);
                setConfirmPassword("");
              } else switchMode("signin");
            }}
          >
            {t("Back")}
          </button>
        ) : (
          <>
            <p>
              {signup
                ? s(
                    "Уже есть аккаунт?",
                    "Already have an account?",
                    "¿Ya tienes una cuenta?",
                    "Déjà un compte ?",
                    "هل لديك حساب؟",
                  )
                : s(
                    "Нет аккаунта?",
                    "No account yet?",
                    "¿No tienes cuenta?",
                    "Pas encore de compte ?",
                    "ليس لديك حساب؟",
                  )}
            </p>
            <button disabled={!!loading} onClick={() => switchMode(signup ? "signin" : "signup")}>
              {signup
                ? t("Sign in")
                : s("Зарегистрироваться", "Sign up", "Regístrate", "S’inscrire", "إنشاء حساب")}
            </button>
            {!signup && (
              <button disabled={!!loading} className="site-forgot" onClick={() => switchMode("signin", true)}>
                {t("Forgot password?")}
              </button>
            )}
          </>
        )}
      </div>
      <LegalDocModal
        docType={legalDoc?.type ?? null}
        fallbackTitle={legalDoc?.title ?? ""}
        externalUrl={legalDoc?.url ?? USER_AGREEMENT_URL}
        onClose={() => setLegalDoc(null)}
      />
    </div>
  );
}
