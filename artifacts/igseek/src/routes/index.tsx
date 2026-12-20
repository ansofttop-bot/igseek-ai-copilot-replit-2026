import { saveWelcomeDraft } from "@/lib/launch";
import { toast } from "sonner";
import {
  Composer,
  Header,
  More,
  SettingsView,
  Welcome,
  type Destination,
} from "@/components/workspace/WorkspaceShell";
import { WorkspaceDrawer } from "@/components/workspace/WorkspaceDrawer";
import { CircleUserRound, Languages, Image as ImageIcon, Globe, Library, BookOpen } from "lucide-react";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { TrailerShowcase, TrailerDialog } from "@/components/Trailer";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import {
  X,
  Sparkles,
  Code2,
  GraduationCap,
  MessageSquare,
  Brain,
  ShieldAlert,
  Cpu,
  Layers,
  ArrowUpRight,
  FileCode2,
  Wand2,
  Volume2,
  Sun,
  Moon,
  AudioLines,
  Mic,
  PhoneCall,
  Radio,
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
      { title: "IGseek — AI chat, code and voice in one workspace" },
      {
        name: "description",
        content:
          "Try a sample chat before signing in. Choose an AI agent, write code with Engine or talk with Wave in IGseek.",
      },
      { property: "og:title", content: "IGseek — AI chat, code and voice in one workspace" },
      {
        property: "og:description",
        content:
          "Explore IGseek with a sample chat. Switch agents, preview code in Engine and discover voice conversations with Wave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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

function PanelShell({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -30px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-reveal={visible ? "in" : "out"}
      className="ig-spot landing-panel-shell landing-scroll-reveal relative w-full max-w-5xl overflow-hidden rounded-3xl border border-border bg-surface/95 p-6 shadow-xl sm:p-10"
    >
      <div className="relative">{children}</div>
    </div>
  );
}

function GoToChatButton({ label, target }: { label?: string; target?: "engine" | "wave" }) {
  const t = useT();
  const text = label ?? t("Go to chat");
  return (
    <Link
      to="/app"
      search={target ? { tab: target } : {}}
      className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-foreground px-6 py-3 text-sm font-semibold text-background shadow-md transition-transform duration-300 hover:-translate-y-0.5 hover:opacity-90"
    >
      <span>{text}</span>
      <ArrowUpRight
        size={14}
        className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
      />
    </Link>
  );
}

function AgentsPanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">
            {t("Agents")}
          </p>
          <h1 className="ig-panel-title">{t("Six minds. One chat.")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t(
              "Each agent is a distinct character and knowledge profile. Switch instantly without losing context.",
            )}
          </p>
        </div>
        <GoToChatButton label={t("Try agents")} />
      </div>
      <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {AGENTS.map((a) => (
          <div
            key={a.name}
            className="landing-feature-card group relative overflow-hidden rounded-2xl border border-border bg-surface-elevated/40 p-4 transition-colors hover:border-foreground/30 hover:bg-surface-elevated/80"
          >
            <div className="flex items-center gap-3">
              <span className="landing-icon-orb grid h-11 w-11 place-items-center rounded-2xl border border-foreground/10 bg-foreground/[0.07] text-foreground transition-all duration-300 group-hover:scale-105 group-hover:border-foreground/25 group-hover:bg-foreground/[0.12]">
                <a.icon size={18} />
              </span>
              <span className="text-base font-semibold text-foreground">{a.name}</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t(a.desc)}</p>
          </div>
        ))}
      </div>
    </PanelShell>
  );
}

function EnginePanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">
            {t("Engine")}
          </p>
          <h1 className="ig-panel-title">{t("Describe a component or an app to build.")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("A tool where AI writes real files and you download the finished project.")}
          </p>
        </div>
        <GoToChatButton label={t("Open Engine")} target="engine" />
      </div>
      <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ENGINE_FEATURES.map((f) => (
          <div
            key={f.title}
            className="landing-feature-card rounded-2xl border border-border bg-surface-elevated/40 p-4 transition-colors hover:border-foreground/30"
          >
            <span className="landing-icon-orb grid h-11 w-11 place-items-center rounded-2xl border border-foreground/10 bg-foreground/[0.07] text-foreground transition-all duration-300 group-hover:scale-105 group-hover:border-foreground/25 group-hover:bg-foreground/[0.12]">
              <f.icon size={18} />
            </span>
            <div className="mt-3 text-base font-semibold text-foreground">{t(f.title)}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t(f.desc)}</p>
          </div>
        ))}
      </div>
    </PanelShell>
  );
}

function WavePanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">
              {t("Wave · Live Voice")}
            </p>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-500">
              LIVE
            </span>
          </div>
          <h1 className="ig-panel-title">{t("Real-time AI voice conversation.")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t(
              "IGseek Wave lets you speak directly with AI in a two-way real-time voice conversation, just like a regular phone call.",
            )}
          </p>
        </div>
        <GoToChatButton label={t("Open Wave")} target="wave" />
      </div>
      <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {WAVE_FEATURES.map((f) => (
          <div
            key={f.title}
            className="landing-feature-card rounded-2xl border border-border bg-surface-elevated/40 p-4 text-left transition-colors hover:border-foreground/30"
          >
            <span className="landing-icon-orb grid h-11 w-11 place-items-center rounded-2xl border border-foreground/10 bg-foreground/[0.07] text-foreground transition-all duration-300 group-hover:scale-105 group-hover:border-foreground/25 group-hover:bg-foreground/[0.12]">
              <f.icon size={18} />
            </span>
            <div className="mt-3 text-base font-semibold text-foreground">{t(f.title)}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t(f.desc)}</p>
          </div>
        ))}
      </div>
    </PanelShell>
  );
}

function ModelsPanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">
            {t("Models")}
          </p>
          <h1 className="ig-panel-title">{t("Three IGseek models + R1.")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("Pick by task: speed, conversation or deep reasoning.")}
          </p>
        </div>
        <GoToChatButton label={t("Choose model")} />
      </div>
      <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MODELS.map((m) => (
          <div
            key={m.name}
            className="landing-feature-card group relative overflow-hidden rounded-2xl border border-border bg-surface-elevated/40 p-5 transition-colors hover:border-foreground/30"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-foreground/10 text-foreground">
                  <Cpu size={18} />
                </span>
                <span className="text-base font-semibold text-foreground truncate">{m.name}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="rounded-full border border-foreground/20 bg-foreground/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-foreground">
                  {m.tier}
                </span>
                <span className="rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                  {m.tag}
                </span>
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{t(m.desc)}</p>
          </div>
        ))}
      </div>
    </PanelShell>
  );
}

const PANELS: Record<TabKey, () => React.ReactElement> = {
  agents: AgentsPanel,
  engine: EnginePanel,
  wave: WavePanel,
  models: ModelsPanel,
};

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
  const login = (target?: "wave" | "engine") => {
    try {
      saveWelcomeDraft(draft);
    } catch {
      if (draft.trim()) {
        toast.error(lang === "ru" ? "Не удалось сохранить текст. Скопируйте его и очистите поле перед входом." : "Storage unavailable. Copy your draft and clear the field before signing in.");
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
  const Panel = PANELS[tab];
  const signIn = () => login();
  const example = () => setPage("demo");
  return (
    <div className="seek-root">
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
            <div className="seek-filters">
              {NAV.map((item) => (
                <button key={item.key} aria-pressed={tab === item.key} onClick={() => setTab(item.key)}>
                  {t(item.label)}
                </button>
              ))}
            </div>
            <div className="seek-scroll">
              <div className="seek-secondary">
                <div key={tab} className="seek-about-panel"><Panel /></div>
                <TrailerShowcase />
                <div className="seek-links">
                  <a href={PRIVACY_POLICY_URL}>{t("Privacy Policy")}</a>
                  <a href={USER_AGREEMENT_URL}>{t("User Agreement")}</a>
                  <PWAInstallButton />
                </div>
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
                {page === "demo" ? (
                  <div className="seek-demo">
                    <button onClick={() => setPage("home")} aria-label={t("Close")}>
                      <X />
                    </button>
                    <HeroChatPreview />
                    <button className="seek-primary" onClick={signIn}>
                      {t("Sign in")}
                    </button>
                  </div>
                ) : (
                  <Welcome
                    demo={example}
                    onPick={(prompt) => {
                      setDraft((prev) => (prev.trim() ? prev + "\n" + prompt : prompt));
                      field.current?.focus();
                    }}
                  />
                )}
              </div>
            </div>
            <div className="seek-input-area">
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
            </div>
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
