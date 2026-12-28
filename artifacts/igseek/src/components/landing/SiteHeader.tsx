import { Link } from "@tanstack/react-router";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  Globe,
  House,
  Layers,
  LayoutGrid,
  LogIn,
  LogOut,
  Moon,
  PanelsTopLeft,
  Sun,
} from "lucide-react";
import { IgseekMark } from "../auth/IgseekMark";
import { syncDocumentLang, useLang, useT, type LangCode } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

const languages = { ru: "Русский", en: "English", es: "Español", fr: "Français", ar: "العربية" };
export function useSiteText() {
  const lang = useLang();
  return (ru: string, en: string, es: string, fr: string, ar: string) => ({ ru, en, es, fr, ar })[lang];
}

export type Section = "home" | "features" | "products" | "overview";

interface Props {
  page: Section | "auth" | "account";
  close?: () => void;
  signOut?: () => void;
  onLanguage?: (lang: LangCode) => void;
  onAdvanced?: () => void;
}

export function Ribbon() {
  return (
    <img
      alt=""
      className="site-ribbon"
      src="/brand/ribbon.webp"
      width="694"
      height="704"
      fetchPriority="high"
    />
  );
}

export function SiteHeader({ page, close, signOut, onLanguage, onAdvanced }: Props) {
  const lang = useLang();
  const t = useT();
  const s = useSiteText();
  const [theme, setTheme] = useTheme();
  const landing = page !== "auth" && page !== "account";
  const nav = [
    ["features", LayoutGrid, s("Возможности", "Features", "Funciones", "Fonctions", "الميزات")],
    ["products", Layers, s("Продукты", "Products", "Productos", "Produits", "المنتجات")],
    ["overview", PanelsTopLeft, s("Обзор", "Overview", "Vista previa", "Aperçu", "نظرة عامة")],
  ] as const;
  const brand = (
    <>
      <IgseekMark />
      <span dir="ltr">IGseek AI</span>
    </>
  );
  return (
    <header className={landing ? "site-nav" : "site-bar"}>
      {close ? (
        <button className="site-brand" aria-label={t("Back")} onClick={close}>
          {brand}
        </button>
      ) : (
        <Link className="site-brand" to="/" hash="">
          {brand}
        </Link>
      )}
      {landing && (
        <nav>
          {nav.map(([key, Icon, label]) => (
            <Link
              key={key}
              to="/"
              hash={key}
              activeOptions={{ includeHash: true }}
              data-selected={page === key}
            >
              <Icon size={17} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      )}
      <Menu.Root dir={lang === "ar" ? "rtl" : "ltr"}>
        <Menu.Trigger className="site-lang" aria-label={t("Change language") + " · " + t("Interface")}>
          <Globe size={17} />
          {lang.toUpperCase()}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="site-popup" sideOffset={8} align="end" collisionPadding={12}>
            <Menu.RadioGroup
              value={lang}
              onValueChange={(value) => {
                const code = value as LangCode;
                try {
                  localStorage.setItem("igseek:lang", code);
                } catch {}
                syncDocumentLang(code);
                window.dispatchEvent(new Event("igseek:lang-change"));
                onLanguage?.(code);
              }}
            >
              {Object.entries(languages).map(([code, label]) => (
                <Menu.RadioItem key={code} value={code}>
                  <span dir="auto" lang={code}>
                    {label}
                  </span>
                  <Menu.ItemIndicator>
                    <Check size={17} />
                  </Menu.ItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
            <Menu.Separator />
            <Menu.Item onSelect={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
              {t(theme === "dark" ? "Switch to light" : "Switch to dark")}
            </Menu.Item>
            {onAdvanced && <Menu.Item onSelect={onAdvanced}>{t("Cloud sync")}</Menu.Item>}
            {close && <Menu.Item onSelect={close}>{t("Back")}</Menu.Item>}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {signOut ? (
        <button className="site-pill" onClick={signOut}>
          {lang === "ru" ? "Выйти" : t("Sign out")}
          <LogOut size={20} />
        </button>
      ) : landing ? (
        <Link className="site-pill" to="/login" search={{ next: "", mobile_auth: "", state: "" }}>
          {t("Sign in")}
          <LogIn size={20} />
        </Link>
      ) : (
        <Link className="site-pill" to="/">
          {s("На главную", "Home", "Inicio", "Accueil", "الرئيسية")}
          <House size={20} />
        </Link>
      )}
    </header>
  );
}
