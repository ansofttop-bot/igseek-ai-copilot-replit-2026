import {
  Composer,
  Drawer,
  Header,
  Dock,
  More,
  SettingsView,
  Welcome,
  type Destination,
} from "@/components/workspace/WorkspaceShell";
import { CircleUserRound, Languages, Image as ImageIcon, Globe, Library, BookOpen } from "lucide-react";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import {
  Play,
  Pause,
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
  VolumeX,
  Maximize2,
  Sun,
  Moon,
  AudioLines,
  Mic,
  PhoneCall,
  Radio,
} from "lucide-react";

import trailerAsset from "@/assets/welcome-trailer.mp4.asset.json";
import { syncDocumentLang, useLang, useT, type LangCode } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { firebaseClient } from "@/lib/firebase-service";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { HeroChatPreview } from "@/components/landing/HeroChatPreview";
import { isApkRuntime } from "@/lib/app-runtime";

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
    icon: Sparkles,
    name: "Universal",
    desc: "Universal IGseek without specialization — a base for any task.",
  },
  { icon: Code2, name: "Coder", desc: "Hardcore engineer: code, architecture, debugging, refactoring." },
  { icon: ShieldAlert, name: "Hacker", desc: "Red-team bias: reverse, offsec, low-level and vuln analysis." },
  { icon: GraduationCap, name: "Mentor", desc: "Explains complex things simply, in layers, with examples." },
  { icon: Brain, name: "Psy", desc: "Cold psychoanalysis and blunt situation breakdown." },
  {
    icon: MessageSquare,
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
  { icon: FileCode2, title: "Real files", desc: "AI writes real project files, not snippets." },
  { icon: Layers, title: "Full project", desc: "Multi-file structure, dependencies, configs." },
  { icon: Wand2, title: "Vibe-code", desc: "Describe an idea in words — get a working prototype." },
  { icon: ArrowUpRight, title: "Export", desc: "Download the archive and continue locally." },
];

const WAVE_FEATURES = [
  { icon: Mic, title: "Voice without typing", desc: "Talk to AI by voice without having to type messages." },
  { icon: Volume2, title: "AI voice replies", desc: "Receive live spoken responses directly from the AI." },
  { icon: Radio, title: "Real-time dialogues", desc: "Have full two-way conversations in real time." },
  {
    icon: AudioLines,
    title: "Natural interruptions",
    desc: "Interrupt the AI and continue the conversation naturally.",
  },
  {
    icon: Sparkles,
    title: "Microphone access",
    desc: "Use your microphone to talk directly with the assistant.",
  },
  {
    icon: PhoneCall,
    title: "Like a phone call",
    desc: "Communicate more naturally, almost like on a regular phone call.",
  },
];

function PanelShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="ig-spot landing-panel-shell relative w-full max-w-5xl overflow-hidden rounded-3xl border border-border bg-surface/95 p-6 shadow-xl sm:p-10">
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
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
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
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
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
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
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

function TrailerShowcase() {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const reduceMotion = useReducedMotion() || isApkRuntime();
  const [muted, setMuted] = useState(true);
  const [hovered, setHovered] = useState(false);

  const playingRef = useRef(false);
  playingRef.current = playing;

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    // Do not autoplay the heavy trailer on initial load.
    let inView = false;
    const sync = () => {
      if (inView && !document.hidden && playingRef.current) v.play().catch(() => {});
      else v.pause();
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        sync();
      },
      { threshold: 0.15 },
    );
    io.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const goFullscreen = () => {
    const v = videoRef.current as any;
    if (!v) return;
    (v.requestFullscreen || v.webkitEnterFullscreen || v.webkitRequestFullscreen)?.call(v);
  };

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.1 }}
      transition={{ duration: reduceMotion ? 0 : 0.24 }}
      className="relative w-full max-w-5xl"
    >
      <div className="mb-4 flex items-center justify-center gap-3 sm:mb-6">
        <span className="h-px w-8 bg-border" />
        <span className="font-pixel text-[10px] uppercase tracking-[0.35em] text-foreground font-semibold">
          {t("Welcome · trailer")}
        </span>
        <span className="h-px w-8 bg-border" />
      </div>

      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        className="group relative z-10 mx-auto"
      >
        <div className="relative overflow-hidden rounded-2xl border border-border bg-black shadow-xl">
          <div className="relative z-10 flex items-center justify-between border-b border-white/10 bg-black/80 px-4 py-2.5 backdrop-blur">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
            </div>
            <div className="flex items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.25em] text-white/60">
              <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
              igseek.ai / trailer
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <button
                onClick={toggleMute}
                className="grid h-7 w-7 place-items-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                aria-label={muted ? t("Unmute") : t("Mute")}
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <button
                onClick={goFullscreen}
                className="grid h-7 w-7 place-items-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                aria-label={t("Fullscreen")}
              >
                <Maximize2 size={14} />
              </button>
            </div>
          </div>

          <div className="relative aspect-video w-full bg-black">
            <video
              ref={videoRef}
              src={trailerAsset.url}
              preload="none"
              muted
              loop
              playsInline
              className="absolute inset-0 h-full w-full object-cover"
              onClick={toggle}
            />

            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)",
              }}
            />

            <button
              onClick={toggle}
              className="absolute inset-0 grid place-items-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
              aria-label={playing ? t("Pause") : t("Play")}
            >
              <motion.span
                initial={false}
                animate={{
                  opacity: hovered || !playing ? 1 : 0,
                  scale: hovered || !playing ? 1 : 0.85,
                }}
                transition={{ duration: reduceMotion ? 0 : 0.15 }}
                className="grid h-16 w-16 place-items-center rounded-full bg-foreground text-background shadow-lg sm:h-20 sm:w-20"
              >
                {playing ? (
                  <Pause size={22} fill="currentColor" />
                ) : (
                  <Play size={24} fill="currentColor" className="translate-x-0.5" />
                )}
              </motion.span>
            </button>

            <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md border border-white/15 bg-black/60 px-2.5 py-1 text-[10px] uppercase tracking-[0.25em] text-white/80 backdrop-blur sm:bottom-4 sm:left-4">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
              {t("Live demo")}
            </div>
          </div>
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-muted-foreground sm:text-sm">
        {t("90 seconds to feel IGseek — agents, reasoning and artifacts in action.")}
      </p>
    </motion.div>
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
  const [query, setQuery] = useState("");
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
      if (draft.trim()) sessionStorage.setItem("igseek:welcome-draft", draft);
      else sessionStorage.removeItem("igseek:welcome-draft");
    } catch {}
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
      <main className="seek-shell">
        {page === "more" ? (
          <More
            menu={() => setMenu(true)}
            go={go}
            extra={
              <div className="seek-links">
                <button onClick={about}>{t("About IGseek")}</button>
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
                <Panel />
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
                    onPick={example}
                    example={{
                      title: t("Explore IGseek"),
                      text: t(
                        "Try a sample conversation before signing in. Switch agents to see code, explanations and ideas.",
                      ),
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
                plugins={[
                  {
                    icon: ImageIcon,
                    label: t("Create image"),
                    color: "#56cafa",
                    run: () => {
                      setDraft(t("Create an image of "));
                      field.current?.focus();
                    },
                  },
                  { icon: Globe, label: t("Web search"), color: "#60b4ff", run: signIn },
                  { icon: Library, label: t("Library"), color: "#ffd875", run: signIn },
                  { icon: BookOpen, label: t("Skills"), color: "#edaf86", run: signIn },
                  { icon: Brain, label: t("Deep Reasoning"), run: signIn },
                ]}
              />
            </div>
          </>
        )}
        <Dock go={go} active={page === "more" || page === "about" ? "more" : "chat"} />
      </main>
      <Drawer
        open={menu}
        close={() => setMenu(false)}
        go={go}
        query={query}
        setQuery={setQuery}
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
      </Drawer>
      {settings && (
        <SettingsView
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
      )}
    </div>
  );
}
