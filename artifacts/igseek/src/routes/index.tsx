import { Ribbon, SiteHeader, useSiteText, type Section } from "@/components/landing/SiteHeader";
import { Features, Overview } from "@/components/landing/ProductViews";
import { Plans } from "@/components/landing/Plans";
import { LandingProductOverview } from "@/components/landing/LandingProductOverview";
import { LANDING_META_TITLE, LANDING_META_DESCRIPTION } from "@/components/landing/product-copy";
import { saveWelcomeDraft } from "@/lib/launch";
import { toast } from "sonner";
import {
  Composer,
  Header,
  More,
  SettingsView,
  type Destination,
} from "@/components/workspace/WorkspaceShell";
import { WorkspaceDrawer } from "@/components/workspace/WorkspaceDrawer";
import { CircleUserRound, Languages, Image as ImageIcon, Globe, Library, BookOpen } from "lucide-react";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { useRouterState, createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { TrailerShowcase, TrailerDialog } from "@/components/Trailer";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import {
  X,
  Sparkles,
  Code2,
  Brain,
  Cpu,
  ArrowUpRight,
  Sun,
  Moon,
} from "lucide-react";

import { syncDocumentLang, useLang, useT, type LangCode } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { firebaseClient } from "@/lib/firebase-service";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { HeroChatPreview } from "@/components/landing/HeroChatPreview";
import {
  LandingCoderIcon,
  LandingCreativeIcon,
  LandingExportIcon,
  LandingFilesIcon,
  LandingHackerIcon,
  LandingLayersIcon,
  LandingMentorIcon,
  LandingPhoneWaveIcon,
  LandingPsyIcon,
  LandingRealtimeIcon,
  LandingSpectrumIcon,
  LandingUniversalIcon,
  LandingVoiceReplyIcon,
  LandingWandIcon,
  LandingWaveMicIcon,
} from "@/components/icons/CustomIcons";

const LANDING_LANGUAGES: { code: LangCode; native: string }[] = [
  { code: "en", native: "English" },
  { code: "ru", native: "Русский" },
  { code: "es", native: "Español" },
  { code: "fr", native: "Français" },
  { code: "ar", native: "العربية" },
];

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem("igseek:mobile_auth_pending") === "1") {
        const state = window.sessionStorage.getItem("igseek:mobile_auth_state") || "";
        const redirectUri = window.sessionStorage.getItem("igseek:mobile_auth_redirect") || "";
        throw redirect({
          to: "/login",
          search: {
            next: "",
            mobile_auth: "1",
            state,
            ...(redirectUri ? { redirect_uri: redirectUri } : {}),
          },
          replace: true,
        });
      }
    } catch (e) {
      if (e && typeof e === "object" && "to" in e) throw e;
    }
    const { data } = await firebaseClient.auth.getSession().catch(() => ({ data: { session: null } }));
    if (data.session?.user) {
      try {
        window.localStorage.setItem("igseek:has_logged_in", "1");
      } catch {}
      throw redirect({ to: "/app", replace: true });
    }
    try {
      window.localStorage.removeItem("igseek:has_logged_in");
    } catch {}
  },
  head: () => ({
    meta: [
      { title: LANDING_META_TITLE },
      {
        name: "description",
        content:
          LANDING_META_DESCRIPTION,
      },
      { property: "og:title", content: LANDING_META_TITLE },
      {
        property: "og:description",
        content:
          LANDING_META_DESCRIPTION,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Landing,
});

type TabKey = "agents" | "engine" | "wave" | "models";

const NAV: { label: string; key: TabKey }[] = [
  { label: "Agents", key: "agents" },
  { label: "Engine", key: "engine" },
  { label: "Wave", key: "wave" },
  { label: "Models", key: "models" },
];

const AGENTS = [
  {
    icon: LandingUniversalIcon,
    name: "Universal",
    desc: "Universal IGseek without specialization — a base for any task.",
  },
  { icon: LandingCoderIcon, name: "Coder", desc: "Hardcore engineer: code, architecture, debugging, refactoring." },
  { icon: LandingHackerIcon, name: "Hacker", desc: "Red-team bias: reverse, offsec, low-level and vuln analysis." },
  { icon: LandingMentorIcon, name: "Mentor", desc: "Explains complex things simply, in layers, with examples." },
  { icon: LandingPsyIcon, name: "Psy", desc: "Cold psychoanalysis and blunt situation breakdown." },
  {
    icon: LandingCreativeIcon,
    name: "Creative",
    desc: "Storytelling, ideas, copy, concepts and creative formats.",
  },
];

const MODELS = [
  {
    name: "IGseek Instinct",
    tier: "Free / Pro",
    tag: "default",
    desc: "Flagship: depth and quality for complex tasks.",
  },
  {
    name: "IGseek Chat",
    tier: "Free / Pro",
    tag: "chat",
    desc: "Conversational model with long context and soft tone.",
  },
  {
    name: "IGseek Flash",
    tier: "Free / Pro",
    tag: "flash",
    desc: "Ultra-fast answers for iterations and short queries.",
  },
  {
    name: "IGseek Reasoner",
    tier: "Pro",
    tag: "reasoner",
    desc: "Reasoning mode with explicit chain of thought.",
  },
];

const ENGINE_FEATURES = [
  { icon: LandingFilesIcon, title: "Real files", desc: "AI writes real project files, not snippets." },
  { icon: LandingLayersIcon, title: "Full project", desc: "Multi-file structure, dependencies, configs." },
  { icon: LandingWandIcon, title: "Vibe-code", desc: "Describe an idea in words — get a working prototype." },
  { icon: LandingExportIcon, title: "Export", desc: "Download the archive and continue locally." },
];

const WAVE_FEATURES = [
  { icon: LandingWaveMicIcon, title: "Voice without typing", desc: "Talk to AI by voice without having to type messages." },
  { icon: LandingVoiceReplyIcon, title: "AI voice replies", desc: "Receive live spoken responses directly from the AI." },
  { icon: LandingRealtimeIcon, title: "Real-time dialogues", desc: "Have full two-way conversations in real time." },
  {
    icon: LandingSpectrumIcon,
    title: "Natural interruptions",
    desc: "Interrupt the AI and continue the conversation naturally.",
  },
  {
    icon: LandingWaveMicIcon,
    title: "Microphone access",
    desc: "Use your microphone to talk directly with the assistant.",
  },
  {
    icon: LandingPhoneWaveIcon,
    title: "Like a phone call",
    desc: "Communicate more naturally, almost like on a regular phone call.",
  },
];

type DetailItem = { title: string; description: string; icon: React.ComponentType<{ size?: number }>; tier?: string };

function AboutDetails({ tab }: { tab: TabKey }) {
  const t = useT();
  const panels: Record<TabKey, { title: string; description: string; cta: string; items: DetailItem[] }> = {
    agents: { title: "Agents", description: "Each agent is a distinct character and knowledge profile. Switch instantly without losing context.", cta: "Try agents",
      items: AGENTS.map(a => ({ title: a.name, description: a.desc, icon: a.icon })) },
    engine: { title: "Engine", description: "A tool where AI writes real files and you download the finished project.", cta: "Open Engine",
      items: ENGINE_FEATURES.map(f => ({ title: f.title, description: f.desc, icon: f.icon })) },
    wave: { title: "Wave · Live Voice", description: "IGseek Wave lets you speak directly with AI in a two-way real-time voice conversation, just like a regular phone call.", cta: "Open Wave",
      items: WAVE_FEATURES.map(f => ({ title: f.title, description: f.desc, icon: f.icon })) },
    models: { title: "Models", description: "Pick by task: speed, conversation or deep reasoning.", cta: "Choose model",
      items: MODELS.map(m => ({ title: m.name, description: m.desc, icon: Cpu, tier: m.tier })) },
  };
  const { title, description, cta, items } = panels[tab];
  return <section className="ig-public-details" aria-labelledby="ig-public-topic">
    <header>
      <h1 id="ig-public-topic">{t(title)}</h1>
      <p>{t(description)}</p>
      <Link to="/app" search={tab === "engine" || tab === "wave" ? { tab } : {}}>{t(cta)} <ArrowUpRight size={15} aria-hidden /></Link>
    </header>
    <ul className="ig-public-rows">
      {items.map(({ title, description, icon: Icon, tier }) => <li key={title}>
        <span className="ig-public-glyph" aria-hidden><Icon size={17} /></span>
        <div><h2>{t(title)}</h2><p>{t(description)}</p></div>
        {tier && <span className="ig-public-tier">{tier}</span>}
      </li>)}
    </ul>
  </section>;
}

function DesignCredit() {
  const ru = useLang() === "ru";
  return <footer className="ig-public-credit">
    <span>{ru ? "Основа дизайна:" : "Design adaptation:"}</span>{" "}
    <a href="https://www.figma.com/community/file/1707078538037983611/linear-style-theme-design-system-ui-kit-for-figma-goop" rel="noopener noreferrer" target="_blank">
      Linear-style Theme · Goop.so &amp; Jordy Arnoldussen
    </a>{" · "}
    <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">CC BY 4.0</a>
  </footer>;
}

function Landing() {
  const t = useT();
  const lang = useLang();
  const navigate = useNavigate();
  const [theme, setTheme] = useTheme();
  const [page, setPage] = useState<"home" | "more" | "about" | "demo">("home");
  const [tab, setTab] = useState<TabKey>("agents");
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useKeyboardViewport();
  useEffect(() => {
    const { data: sub } = firebaseClient.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void navigate({ to: "/app", replace: true });
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);
  const login = (target?: "wave" | "engine", prompt = draft) => {
    try {
      saveWelcomeDraft(prompt);
    } catch {
      if (prompt.trim()) {
        toast.error(lang === "ru" ? "Не удалось сохранить запрос. Попробуйте ещё раз или откройте IGseek без примера." : "Could not save your prompt. Try again or open IGseek without the example.");
        return;
      }
    }
    void navigate({ to: "/app", search: target ? { tab: target } : {} });
  };
  const go = (id: Destination) => {
    if (id === "chat") setPage("home");
    else if (id === "more") setPage("more");
    else if (id === "settings") setSettings(true);
    else login(id === "wave" || id === "engine" ? id : undefined);
  };
  const about = () => {
    setSettings(false);
    setPage("about");
  };
  const signIn = () => login();
  const example = () => setPage("demo");
  const s = useSiteText();
  const hash = useRouterState({select: state => state.location.hash});
  const section:Section = hash==="features" || hash==="products" || hash==="overview" ? hash : "home";
  const signup = () => void navigate({to:"/login",search:{next:"",state:"",mobile_auth:"",mode:"signup"}});
  if (page === "home") return <main className="ig-site site-public" key={section} data-section={section}>
    <SiteHeader page={section}/>
    <div className="site-content">
      {section==="features" ? <Features/> : section==="overview" ? <Overview demo={example}/> : section==="products"
        ? <Plans select={plan=>plan==="free" ? signup() : void navigate({to:"/app",search:{plan}})}/>
        : <>
          <section className="site-hero">
            <div>
              <h1>{s("От вопроса","From question","De pregunta","De la question","من سؤال")}<br/>
                <span>{s("до проекта.","to project.","a proyecto.","au projet.","إلى مشروع.")}</span>
              </h1>
              <p>{s("IGseek AI найдёт источники, составит план и напишет код для вашего приложения.","IGseek AI finds sources, creates a plan and writes the code for your app.","IGseek AI busca fuentes, crea un plan y escribe el código de tu aplicación.","IGseek AI trouve des sources, prépare un plan et écrit le code de votre application.","يبحث IGseek AI عن المصادر ويضع خطة ويكتب كود تطبيقك.")}</p>
              <div>
                <button className="site-pill" onClick={signup}>{s("Начать","Get started","Empezar","Commencer","ابدأ")}<ArrowUpRight size={20}/></button>
                <Link className="site-pill" to="/login" search={{next:"",state:"",mobile_auth:""}}>{t("Sign in")}</Link>
              </div>
            </div>
            <Ribbon/>
          </section>
          <div className="site-more">
            <LandingProductOverview lang={lang}/>
            <div>
              <button onClick={example}>{s("Демо чата","Chat demo","Demo de chat","Démo du chat","عرض الدردشة")}</button>
              <button onClick={about}>{t("About IGseek")}</button>
              <button onClick={()=>login("wave")}>Wave</button>
              <a href={PRIVACY_POLICY_URL}>{t("Privacy Policy")}</a>
              <a href={USER_AGREEMENT_URL}>{t("User Agreement")}</a>
              <PWAInstallButton/>
            </div>
          </div>
        </>}
    </div>
  </main>;
  return (
    <div className="seek-root ig-public">
      <main className="seek-shell" data-view={page}>
        {page === "more" ? (
          <More
            menu={() => setMenu(true)}
            go={go}
            extra={
              <div className="seek-links">
                <button onClick={about}>{t("About IGseek")}</button>
                <TrailerDialog />
                <button onClick={signIn}>{t("Sign in")}</button>
              </div>
            }
          />
        ) : page === "about" ? (
          <>
            <Header title="IGseek" back={() => setPage("home")}>
              <button onClick={signIn} aria-label={t("Sign in")}>
                <CircleUserRound />
              </button>
            </Header>
            <div className="seek-filters ig-public-topics" role="group" aria-label={t("About IGseek")}>
              {NAV.map((item) => (
                <button key={item.key} aria-pressed={tab === item.key} onClick={() => setTab(item.key)}>
                  {t(item.label)}
                </button>
              ))}
            </div>
            <div className="seek-scroll">
              <div className="seek-secondary">
                <AboutDetails tab={tab} />
                <TrailerShowcase />
                <div className="seek-links">
                  <a href={PRIVACY_POLICY_URL}>{t("Privacy Policy")}</a>
                  <a href={USER_AGREEMENT_URL}>{t("User Agreement")}</a>
                  <PWAInstallButton />
                </div>
                <DesignCredit />
              </div>
            </div>
          </>
        ) : (
          <>
            <Header menu={() => setMenu(true)} wave={() => login("wave")}>
              <button className="seek-login" onClick={signIn}>
                {t("Sign in")}
              </button>
            </Header>
            <div className="seek-scroll">
              <div className="seek-chat">
                  <div className="seek-demo">
                    <button onClick={() => setPage("home")} aria-label={t("Close")}>
                      <X />
                    </button>
                    <HeroChatPreview />
                    <button className="seek-primary" onClick={signIn}>
                      {t("Sign in")}
                    </button>
                  </div>
              </div>
            </div>
            {page === "demo" && <div className="seek-input-area">
              <Composer
                field={field}
                value={draft}
                change={setDraft}
                send={signIn}
                mic={signIn}
                attach={signIn}
                model="IGseek Instinct"
                choose={() => {
                  setTab("models");
                  about();
                }}
                shortcuts={[{ icon: Code2, label: "Engine", run: () => go("engine") }]}
                plugins={[
                  {
                    icon: ImageIcon,
                    label: t("Create image"),
                    chip: t("Image"),
                    run: () => {
                      setDraft(t("Create an image of "));
                      field.current?.focus();
                    },
                  },
                  { icon: Globe, label: t("Web search"), chip: t("Search"), run: signIn },
                  { icon: Library, label: t("Library"), chip: true, run: signIn },
                  { icon: BookOpen, label: t("Skills"), chip: true, run: signIn },
                  { icon: Brain, label: t("Deep Reasoning"), run: signIn },
                ]}
              />
            </div>}
          </>
        )}
      </main>
      <WorkspaceDrawer
        open={menu}
        close={() => setMenu(false)}
        go={go}
        active={page === "more" || page === "about" ? "more" : "chat"}
        newChat={() => {
          setPage("home");
          setDraft("");
        }}
      >
        <button className="seek-signin-row" onClick={signIn}>
          {t("Sign in to start your own chat.")}
        </button>
        <button
          className="seek-signin-row"
          onClick={() => {
            setMenu(false);
            about();
          }}
        >
          {t("About IGseek")}
        </button>
      </WorkspaceDrawer>
      <SettingsView
          open={settings}
          close={() => setSettings(false)}
          info={about}
          groups={[
            [
              { icon: CircleUserRound, label: t("Sign in"), run: signIn },
              { icon: Sparkles, label: t("About IGseek"), run: about },
            ],
            [
              {
                icon: theme === "dark" ? Moon : Sun,
                label: t("Interface"),
                detail: t(theme === "dark" ? "Dark" : "Light"),
                run: () => setTheme(theme === "dark" ? "light" : "dark"),
              },
            ],
            LANDING_LANGUAGES.map((l) => ({
              icon: Languages,
              label: l.native,
              detail: l.code === lang ? "✓" : "",
              run: () => {
                try {
                  localStorage.setItem("igseek:lang", l.code);
                } catch {}
                syncDocumentLang(l.code);
                window.dispatchEvent(new Event("igseek:lang-change"));
              },
            })),
          ]}
      />
    </div>
  );
}
