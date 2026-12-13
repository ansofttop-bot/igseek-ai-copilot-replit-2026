import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Play,
  Pause,
  Menu,
  X,
  Bot,
  Sparkles,
  Code2,
  GraduationCap,
  MessageSquare,
  Brain,
  ShieldAlert,
  Cpu,
  Zap,
  Layers,
  ArrowUpRight,
  Check,
  FileCode2,
  Wand2,
  Volume2,
  VolumeX,
  Maximize2,
  Heart,
  Loader2,
  Sun,
  Moon,
  AudioLines,
  Mic,
  PhoneCall,
  Radio,
  ChevronDown,
  Smartphone,
} from "lucide-react";

import logoAsset from "@/assets/igseek-logo.png";
import trailerAsset from "@/assets/welcome-trailer.mp4.asset.json";
import { syncDocumentLang, useLang, useT, type LangCode } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { auth } from "@/lib/firebase";
import { firebaseClient } from "@/lib/firebase-service";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { HeroChatPreview } from "@/components/landing/HeroChatPreview";
import { HeadlineReveal } from "@/components/visuals/HeadlineReveal";
import { PortalRings } from "@/components/fx/FogSweep";
import { AnimatedCounter, CornerBrackets, MagneticWrap, PolygonWipeReveal, ScanlineBeam, ScrollProgressBar, Tilt3DCard, VolumetricLightRays } from "@/components/premium/KineticEffects";
import { LetterReveal } from "@/components/fx/TextReveal";
import { InterfaceShaderBackdrop } from "@/components/visuals/InterfaceShaderBackdrop";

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
      { title: "IGseek — AI copilot for creators & builders" },
      {
        name: "description",
        content:
          "IGseek — specialized AI agents, reasoning mode and code artifacts in one chat. Minimalism, speed and depth.",
      },
      { property: "og:title", content: "IGseek — AI copilot for creators & builders" },
      { property: "og:description", content: "IGseek — specialized AI agents, reasoning mode and code artifacts in one chat. Minimalism, speed and depth." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

type TabKey = "engine" | "wave" | "models";

const NAV: { label: string; key: TabKey }[] = [
  { label: "ENGINE", key: "engine" },
  { label: "WAVE", key: "wave" },
  { label: "MODELS", key: "models" },
];

function Logo({ size = 24 }: { size?: number }) {
  return (
    <span
      role="img"
      aria-label="IGseek"
      className="logo-mark inline-block shrink-0"
      style={{
        width: size,
        height: size,
        WebkitMaskImage: `url(${logoAsset})`,
        maskImage: `url(${logoAsset})`,
      }}
    />
  );
}

function Ticker() {
  const items = ["Multi-agent", "Instinct 4.0", "F1", "3.2 Chat", "Reasoner", "Artifacts"];
  const loop = [...items, ...items, ...items, ...items];
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 border-t border-border bg-surface/70 py-4 backdrop-blur"
      style={{
        maskImage: "linear-gradient(to right, transparent, #000 10%, #000 90%, transparent)",
        WebkitMaskImage: "linear-gradient(to right, transparent, #000 10%, #000 90%, transparent)",
      }}
    >
      <div
        className="flex items-center gap-14 whitespace-nowrap"
        style={{ animation: "igseek-ticker 28s linear infinite", width: "max-content" }}
      >
        {loop.map((t, i) => (
          <div key={i} className="flex items-center gap-3 opacity-80">
            <span className="grid h-7 w-7 place-items-center rounded-md border border-border bg-surface-elevated text-foreground">
              <Bot className="h-3.5 w-3.5" />
            </span>
            <span className="text-[20px] font-normal tracking-wide text-foreground">{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const AGENTS = [
  { icon: Sparkles, name: "Universal", desc: "Universal IGseek without specialization — a base for any task." },
  { icon: Code2, name: "Coder", desc: "Hardcore engineer: code, architecture, debugging, refactoring." },
  { icon: ShieldAlert, name: "Hacker", desc: "Red-team bias: reverse, offsec, low-level and vuln analysis." },
  { icon: GraduationCap, name: "Mentor", desc: "Explains complex things simply, in layers, with examples." },
  { icon: Brain, name: "Psy", desc: "Cold psychoanalysis and blunt situation breakdown." },
  { icon: MessageSquare, name: "Creative", desc: "Storytelling, ideas, copy, concepts and creative formats." },
];

const MODELS = [
  { name: "IGseek Instinct", tier: "Free / Pro", tag: "default", desc: "Flagship: depth and quality for complex tasks." },
  { name: "IGseek Chat", tier: "Free / Pro", tag: "chat", desc: "Conversational model with long context and soft tone." },
  { name: "IGseek Flash", tier: "Free / Pro", tag: "flash", desc: "Ultra-fast answers for iterations and short queries." },
  { name: "IGseek Reasoner", tier: "Pro", tag: "reasoner", desc: "Reasoning mode with explicit chain of thought." },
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
  { icon: AudioLines, title: "Natural interruptions", desc: "Interrupt the AI and continue the conversation naturally." },
  { icon: Sparkles, title: "Microphone access", desc: "Use your microphone to talk directly with the assistant." },
  { icon: PhoneCall, title: "Like a phone call", desc: "Communicate more naturally, almost like on a regular phone call." },
];

function PanelShell({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 32, scale: 0.97, clipPath: "inset(6% 4% 6% 4% round 28px)" }}
      animate={{ opacity: 1, y: 0, scale: 1, clipPath: "inset(0% 0% 0% 0% round 24px)" }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
      className="ig-spot landing-panel-shell relative w-full max-w-5xl overflow-hidden rounded-3xl border border-border bg-surface/95 p-6 shadow-xl sm:p-10"
    >
      <div className="relative">{children}</div>
    </motion.div>
  );
}

function GoToChatButton({ label, target }: { label?: string; target?: "engine" | "wave" }) {
  const t = useT();
  const text = label ?? t("Go to chat");
  return (
    <Link
      to="/app"
      search={target ? {tab:target} : {}}
      className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-foreground px-6 py-3 text-sm font-semibold text-background shadow-md transition-transform duration-300 hover:-translate-y-0.5 hover:opacity-90"
    >
      <Play size={14} fill="currentColor" />
      <span className="tracking-wider">{text}</span>
      <ArrowUpRight size={14} className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </Link>
  );
}

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};
const item = {
  hidden: { opacity: 0, y: 18, filter: "blur(8px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.7, ease: [0.16, 1, 0.3, 1] as const } },
};

function AgentsPanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">{t("Agents")}</p>
          <h2 className="font-serif-i mt-1 text-3xl sm:text-5xl text-foreground">{t("Six minds. One chat.")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("Each agent is a distinct character and knowledge profile. Switch instantly without losing context.")}
          </p>
        </div>
        <GoToChatButton label={t("Try agents")} />
      </div>
      <motion.div variants={stagger} initial="hidden" animate="show" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {AGENTS.map((a) => (
          <motion.div
            key={a.name}
            variants={item}
            whileHover={{ y: -4 }}
            className="landing-feature-card group relative overflow-hidden rounded-2xl border border-border bg-surface-elevated/40 p-4 transition-colors hover:border-foreground/30 hover:bg-surface-elevated/80"
          >
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
                <a.icon size={18} />
              </span>
              <span className="text-base font-semibold text-foreground">{a.name}</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t(a.desc)}</p>
          </motion.div>
        ))}
      </motion.div>
    </PanelShell>
  );
}

function EnginePanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">{t("Engine")}</p>
          <h2 className="font-serif-i mt-1 text-3xl sm:text-5xl text-foreground">{t("Vibe-code entire projects.")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("A tool where AI writes real files and you download the finished project.")}
          </p>
        </div>
        <GoToChatButton label={t("Open Engine")} target="engine" />
      </div>
      <motion.div variants={stagger} initial="hidden" animate="show" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ENGINE_FEATURES.map((f) => (
          <motion.div
            key={f.title}
            variants={item}
            whileHover={{ y: -4 }}
            className="landing-feature-card rounded-2xl border border-border bg-surface-elevated/40 p-4 transition-colors hover:border-foreground/30"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
              <f.icon size={18} />
            </span>
            <div className="mt-3 text-base font-semibold text-foreground">{t(f.title)}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t(f.desc)}</p>
          </motion.div>
        ))}
      </motion.div>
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
            <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">{t("Wave · Live Voice")}</p>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-500">
              LIVE
            </span>
          </div>
          <h2 className="font-serif-i mt-1 text-3xl sm:text-5xl text-foreground">{t("Real-time AI voice conversation.")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("IGseek Wave lets you speak directly with AI in a two-way real-time voice conversation, just like a regular phone call.")}
          </p>
        </div>
        <GoToChatButton label={t("Open Wave")} target="wave" />
      </div>
      <motion.div variants={stagger} initial="hidden" animate="show" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {WAVE_FEATURES.map((f) => (
          <motion.div
            key={f.title}
            variants={item}
            whileHover={{ y: -4 }}
            className="landing-feature-card rounded-2xl border border-border bg-surface-elevated/40 p-4 text-left transition-colors hover:border-foreground/30"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-foreground/10 text-foreground">
              <f.icon size={18} />
            </span>
            <div className="mt-3 text-base font-semibold text-foreground">{t(f.title)}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t(f.desc)}</p>
          </motion.div>
        ))}
      </motion.div>
    </PanelShell>
  );
}

function ModelsPanel() {
  const t = useT();
  return (
    <PanelShell>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-pixel text-xs uppercase tracking-[0.3em] text-foreground font-semibold">{t("Models")}</p>
          <h2 className="font-serif-i mt-1 text-3xl sm:text-5xl text-foreground">{t("Three IGseek models + R1.")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("Pick by task: speed, conversation or deep reasoning.")}
          </p>
        </div>
        <GoToChatButton label={t("Choose model")} />
      </div>
      <motion.div variants={stagger} initial="hidden" animate="show" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MODELS.map((m) => (
          <motion.div
            key={m.name}
            variants={item}
            whileHover={{ y: -4 }}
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
          </motion.div>
        ))}
      </motion.div>
    </PanelShell>
  );
}

function TrailerShowcase() {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const reduceMotion = useReducedMotion();
  const [muted, setMuted] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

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
      void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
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

  const onMove = (e: React.MouseEvent) => {
    const el = wrapRef.current;
    if (!el || reduceMotion) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setTilt({ x: -py * 4, y: px * 4 });
  };
  const onLeave = () => {
    setTilt({ x: 0, y: 0 });
    setHovered(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 60, scale: 0.9, filter: "blur(16px)", clipPath: "inset(10% 8% 10% 8% round 32px)" }}
      whileInView={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)", clipPath: "inset(0% 0% 0% 0% round 0px)", transitionEnd: { filter: "none", clipPath: "none" } }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
      className="relative mt-12 w-full max-w-5xl px-2 sm:mt-16 sm:px-4"
    >
      <div className="mb-4 flex items-center justify-center gap-3 sm:mb-6">
        <span className="h-px w-8 bg-border" />
        <span className="font-pixel text-[10px] uppercase tracking-[0.35em] text-foreground font-semibold">
          {t("Welcome · trailer")}
        </span>
        <span className="h-px w-8 bg-border" />
      </div>

      <div
        ref={wrapRef}
        onMouseEnter={() => setHovered(true)}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        className="group relative z-10 mx-auto"
        style={{
          perspective: 1400,
        }}
      >
        <motion.div
          animate={{ rotateX: tilt.x, rotateY: tilt.y }}
          transition={{ type: "spring", stiffness: 120, damping: 15 }}
          style={{ transformStyle: "preserve-3d" }}
          className="relative overflow-hidden rounded-2xl border border-border bg-black shadow-xl"
        >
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
                background:
                  "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)",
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
                transition={{ duration: 0.25 }}
                className="grid h-16 w-16 place-items-center rounded-full bg-foreground text-background shadow-lg sm:h-20 sm:w-20"
              >
                {playing ? <Pause size={22} fill="currentColor" /> : <Play size={24} fill="currentColor" className="translate-x-0.5" />}
              </motion.span>
            </button>

            <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md border border-white/15 bg-black/60 px-2.5 py-1 text-[10px] uppercase tracking-[0.25em] text-white/80 backdrop-blur sm:bottom-4 sm:left-4">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
              {t("Live demo")}
            </div>
          </div>
        </motion.div>
      </div>

      <p className="mt-6 text-center text-xs text-muted-foreground sm:text-sm">
        {t("90 seconds to feel IGseek — agents, reasoning and artifacts in action.")}
      </p>
    </motion.div>
  );
}


const PANELS: Record<TabKey, () => React.ReactElement> = {
  engine: EnginePanel,
  wave: WavePanel,
  models: ModelsPanel,
};

function Landing() {
  const t = useT();
  const lang = useLang();
  const navigate = useNavigate();
  const [theme, setTheme] = useTheme();
  const reduceMotion = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const landingScrollRef = useRef<HTMLDivElement>(null);
  const [langOpen, setLangOpen] = useState(false);
  const [tab, setTab] = useState<TabKey | null>(null);
  useEffect(() => {
    if (!langOpen) return;
    const close = (e: PointerEvent) => { if (e.target instanceof Element && !e.target.closest("[data-ig-language]")) setLangOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [langOpen]);
  const changeLang = (code: LangCode) => {
    try { window.localStorage.setItem("igseek:lang", code); } catch {}
    syncDocumentLang(code);
    window.dispatchEvent(new Event("igseek:lang-change"));
    setLangOpen(false);
  };
  const [checkingSession, setCheckingSession] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    if ((window as any).__igseekCleanSlateAuthReset) return false;
    try { return Boolean(auth.currentUser) || window.localStorage.getItem("igseek:has_logged_in") === "1"; } catch { return Boolean(auth.currentUser); }
  });

  useEffect(() => {
    let cancelled = false;
    const goToApp = (persistFlag = true) => {
      if (persistFlag) {
        try {
          window.localStorage.setItem("igseek:has_logged_in", "1");
        } catch {}
      }
      if (!cancelled) {
        void navigate({ to: "/app", replace: true });
      }
    };

    if (!(window as any).__igseekCleanSlateAuthReset && auth.currentUser) {
      goToApp(true);
      return;
    }

    void firebaseClient.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session?.user) {
        goToApp(true);
      } else {
        setCheckingSession(false);
      }
    }).catch(() => { if (!cancelled) setCheckingSession(false); });

    const { data: sub } = firebaseClient.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        goToApp(true);
      }
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  if (checkingSession || (typeof window !== "undefined" && !(window as any).__igseekCleanSlateAuthReset && auth.currentUser)) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background text-foreground">
        <div className="ig-preloader" role="status" aria-live="polite">
          <span className="ig-preloader__mark"><Logo size={40} /></span>
          <span className="ig-preloader__bar ig-skeleton" aria-hidden="true" />
          <span className="sr-only">Loading</span>
        </div>
      </div>
    );
  }

  const openTab = (k: TabKey) => {
    setTab(k);
    setMenuOpen(false);
    landingScrollRef.current?.scrollTo({ top: 0 });
  };
  const closeTab = () => { setTab(null); landingScrollRef.current?.scrollTo({ top: 0 }); };

  const ActivePanel = tab ? PANELS[tab] : null;

  return (
    <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
    <div data-fx-cursor className="igseek-landing ig-ux-landing relative flex h-screen w-full flex-col overflow-hidden bg-background text-foreground">
      <InterfaceShaderBackdrop />
      <ScrollProgressBar containerRef={landingScrollRef} />
      <div aria-hidden="true" className="landing-field ig-ux-decor">
        <div className="landing-field__glow" />
        <div className="ig-ux-light-rays"><VolumetricLightRays /></div>
        <div className="landing-field__tiles" />
      </div>

      <div className="relative z-30 flex justify-center px-3 pt-3 md:pt-6">
        <nav aria-label={t("Navigation")} className="landing-nav flex items-center gap-3 rounded-xl border border-border bg-surface/85 px-3 py-2 shadow-sm backdrop-blur-md sm:gap-5 sm:px-4 sm:py-3 md:gap-6 md:px-6">
          <button onClick={closeTab} className="flex items-center gap-2 px-1 cursor-pointer">
            <span className="text-[13px] font-bold tracking-[0.24em] sm:text-sm text-foreground">IGSEEK</span>
          </button>
          <div className="hidden items-center gap-5 sm:flex md:gap-6">
            {NAV.map((n) => {
              const active = tab === n.key;
              return (
                <button
                  key={n.label}
                  onClick={() => openTab(n.key)}
                  aria-pressed={active}
                  className={`relative inline-flex items-center gap-1.5 text-sm font-medium tracking-wide transition-colors ${
                    active ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{n.label}</span>
                  {active && (
                    <motion.span
                      layoutId="nav-underline"
                      className="absolute -bottom-1 left-0 right-0 h-[2px] rounded-full bg-foreground"
                    />
                  )}
                </button>
              );
            })}
            <Link
              to="/app"
              className="text-sm font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
            >
              APP
            </Link>
            <div data-ig-language className="relative">
              <button
                type="button"
                onClick={() => setLangOpen((v) => !v)}
                aria-expanded={langOpen}
                onKeyDown={(e) => { if (e.key === "Escape") setLangOpen(false); }}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                title={t("Language")}
                aria-label={t("Change language")}
              >
                <span>文A</span>
                <ChevronDown size={12} />
              </button>
              {langOpen && (
                <div className="absolute right-0 top-full mt-2 w-40 rounded-2xl border border-border bg-surface p-1 shadow-xl z-50">
                  {LANDING_LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => changeLang(l.code)}
                      onKeyDown={(e) => { if (e.key === "Escape") setLangOpen(false); }}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs rounded-xl transition-colors cursor-pointer ${
                        lang === l.code
                          ? "bg-foreground/10 font-semibold text-foreground"
                          : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                      }`}
                    >
                      <span>{l.native}</span>
                      {lang === l.code && <Check size={13} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              className="p-1 rounded-lg text-muted-foreground transition-colors hover:text-foreground"
              title={theme === "dark" ? t("Switch to light") : t("Switch to dark")}
              aria-label={t("Toggle theme")}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
          <div className="flex items-center gap-2 sm:hidden">
            <div data-ig-language className="relative">
              <button
                type="button"
                onClick={() => setLangOpen((v) => !v)}
                aria-expanded={langOpen}
                onKeyDown={(e) => { if (e.key === "Escape") setLangOpen(false); }}
                className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                title={t("Language")}
                aria-label={t("Change language")}
              >
                <span>文A</span>
              </button>
              {langOpen && (
                <div className="absolute right-0 top-full mt-2 w-40 rounded-2xl border border-border bg-surface p-1 shadow-xl z-50">
                  {LANDING_LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => changeLang(l.code)}
                      onKeyDown={(e) => { if (e.key === "Escape") setLangOpen(false); }}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs rounded-xl transition-colors cursor-pointer ${
                        lang === l.code
                          ? "bg-foreground/10 font-semibold text-foreground"
                          : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                      }`}
                    >
                      <span>{l.native}</span>
                      {lang === l.code && <Check size={13} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              className="p-1 rounded-lg text-muted-foreground transition-colors hover:text-foreground"
              title={theme === "dark" ? t("Switch to light") : t("Switch to dark")}
              aria-label={t("Toggle theme")}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              ref={menuTriggerRef}
              className="p-1 text-muted-foreground transition-opacity hover:text-foreground"
              onClick={() => setMenuOpen(true)}
              aria-label={t("Open menu")}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
            >
              <Menu size={20} />
            </button>
          </div>
        </nav>
      </div>

      <div ref={landingScrollRef} className="ig-editorial-scroll relative z-10 flex flex-1 flex-col items-center overflow-y-auto px-4 pt-12 pb-24 text-center sm:pt-16 md:pt-20 md:pb-28">
        <AnimatePresence mode="wait">
          {!tab ? (
            <motion.div
              key="hero"
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="ig-welcome-page flex w-full max-w-[1080px] flex-col items-center"
            >
              <div className="ig-editorial-intro">
              {/* Act I: Editorial introduction */}
              <section className="ig-welcome-hero flex w-full flex-col items-center text-center">
                <div className="ig-welcome-emblem relative mb-7 flex items-center justify-center sm:mb-8">
                  <PortalRings size={230} />
                  <Logo size={54} />
                </div>

                <h1 className="ig-welcome-headline font-serif-i max-w-4xl px-2 tracking-[-0.03em] text-foreground">
                  <span className="landing-heading-line">
                    <LetterReveal text={t("One chat.")} delay={0.12} stagger={0.032} />
                  </span>
                  <span className="landing-heading-line landing-heading-line--accent">
                    <HeadlineReveal text={`${t("Many")} ${t("minds")}.`} />
                  </span>
                </h1>

                <p className="fx-rise fx-rise-2 ig-welcome-lead mt-5 max-w-[600px] px-2 text-[14px] leading-[1.65] text-muted-foreground sm:mt-6 sm:text-[15.5px]">
                  {t("Research, write, build and talk to AI in one workspace. Specialized agents help you move from a question to a useful result.")}
                </p>

                <div className="ig-welcome-cta-row mt-8 flex w-full flex-wrap items-center justify-center gap-3 sm:mt-9 sm:w-auto">
                  <MagneticWrap strength={0.18}>
                    <Link
                      to="/app"
                      className="group landing-primary-cta"
                    >
                      <span>{t("Start chatting")}</span>
                      <span className="landing-primary-cta__icon" aria-hidden="true"><ArrowUpRight size={16} strokeWidth={2.2} /></span>
                    </Link>
                  </MagneticWrap>
                  <button type="button" className="ig-ux-secondary" onClick={() => document.getElementById("ig-product-tour")?.scrollIntoView({ block: "start" })}><Play size={15} aria-hidden="true" />{t("See how it works")}</button>
                  <PWAInstallButton variant="inline" />
                </div>
              </section>

              {/* Act II: Monumental Interactive Showcase Stage + Bento Spec Strip */}
              <section id="ig-product-tour" aria-label={t("Product demo")} className="ig-welcome-showcase mt-12 w-full sm:mt-16">
                <div className="ig-welcome-stage relative mx-auto w-full max-w-[920px] rounded-[28px] p-2 sm:p-3">
                  <Tilt3DCard maxTilt={4} className="relative rounded-[22px]">
                    <CornerBrackets />
                    <ScanlineBeam />
                    <HeroChatPreview />
                  </Tilt3DCard>
                </div>

                <dl className="fx-rise fx-rise-3 ig-welcome-bento ig-rack-focus relative mx-auto mt-5 grid w-full max-w-[920px] grid-cols-2 gap-3 sm:mt-6 sm:grid-cols-4">
                  <div className="ig-welcome-bento__tile relative">
                    <dt>{t("Agents")}</dt>
                    <dd><AnimatedCounter to={6} /></dd>
                  </div>
                  <div className="ig-welcome-bento__tile relative">
                    <dt>{t("Models")}</dt>
                    <dd><AnimatedCounter to={3} /></dd>
                  </div>
                  <div className="ig-welcome-bento__tile relative">
                    <dt>{t("Reasoner")}</dt>
                    <dd>R1</dd>
                  </div>
                  <div className="ig-welcome-bento__tile relative">
                    <dt>{t("Artifacts")}</dt>
                    <dd className="inline-flex items-center gap-1.5">
                      <Zap size={16} aria-hidden="true" className="ig-welcome-bento__zap" />
                      <span>{t("beta")}</span>
                    </dd>
                  </div>
                </dl>
              </section>

              </div>

              <section className="ig-ux-tour" aria-label={t("Features")}>
                <h2 className="font-serif-i">{t("Features")}</h2>
                <div className="ig-ux-tour-grid">
                  {([{ key: "engine", icon: Code2, title: "Engine", description: "Vibe-code entire projects." }, { key: "wave", icon: AudioLines, title: "Wave", description: "Real-time AI voice conversation." }, { key: "models", icon: Brain, title: "Models", description: "Three IGseek models + R1." }] as const).map(({ key, icon: Icon, title, description }) => (
                    <motion.button type="button" key={key} initial={reduceMotion ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.2 }} transition={{ duration: 0.35 }} className="ig-ux-tour-card" onClick={() => openTab(key)}>
                      <Icon size={22} aria-hidden="true" /><strong>{t(title)}</strong><span>{t(description)}</span><ArrowUpRight size={17} aria-hidden="true" />
                    </motion.button>
                  ))}
                </div>
                <div className="ig-ux-bento">
                  {([{ icon: Layers, title: "Skills", description: "Choose specialized instructions for your task." }, { icon: Wand2, title: "Video Studio", description: "Create motion with code or supported cloud tools." }, { icon: MessageSquare, title: "Image search", description: "Explore real images and their sources in chat." }, { icon: Zap, title: "Flow", description: "Organize repeatable work in one place." }] as const).map(({icon: Icon,title,description}) => (
                    <motion.div key={title} className="ig-ux-bento-card" initial={reduceMotion ? false : { opacity: 0, y: 10 }} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:0.15}}>
                      <Icon size={22} aria-hidden="true" className="text-brand"/><h3>{t(title)}</h3><p>{t(description)}</p>
                    </motion.div>
                  ))}
                </div>
              </section>

              {/* Act III: Cinematic Trailer Theater + Companion Link */}
              <section className="ig-welcome-theater mt-14 flex w-full max-w-[920px] flex-col items-center sm:mt-20">
                <PolygonWipeReveal className="w-full flex justify-center">
                  <TrailerShowcase />
                </PolygonWipeReveal>

                <a
                  href="https://snack.expo.dev/FBMVtm_JQSy57x_KIoKpa"
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t("Open in Expo Go")}
                  className="ig-welcome-expo mt-9 inline-flex items-center gap-2 rounded-full border border-border/80 px-4 py-2 text-xs font-medium text-muted-foreground transition-all hover:border-foreground/35 hover:text-foreground"
                >
                  <Smartphone size={14} aria-hidden="true" />
                  <span>{t("Open in Expo Go")}</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              </section>
              <section className="ig-ux-final"><h2 className="font-serif-i">{t("One chat.")} {t("Many")} {t("minds")}.</h2><GoToChatButton label={t("Start chatting")} /></section>
              <footer className="ig-ux-footer"><span>IGseek</span><a href={USER_AGREEMENT_URL} target="_blank" rel="noopener noreferrer">{t("User agreement")}</a><a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">{t("Privacy policy")}</a></footer>
            </motion.div>
          ) : (
            <motion.div
              key={tab}
              className="flex w-full flex-col items-center pb-28"
              initial={{ opacity: 0, y: 20, filter: "blur(14px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
              exit={{ opacity: 0, y: -12, filter: "blur(12px)" }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="mb-4 flex w-full max-w-5xl items-center justify-between">
                <button
                  onClick={closeTab}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/80 px-3 py-1.5 text-xs text-foreground backdrop-blur-md transition-colors hover:bg-surface-elevated"
                >
                  <X size={12} /> {t("Close")}
                </button>
              </div>
              {ActivePanel && <ActivePanel />}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <DialogPrimitive.Portal>
      <DialogPrimitive.Content
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          menuTriggerRef.current?.focus();
        }}
        className="fixed inset-0 z-50 flex flex-col bg-background/98 text-foreground backdrop-blur-md"
      >
        <DialogPrimitive.Title className="sr-only">{t("Open menu")}</DialogPrimitive.Title>
        <div className="flex items-center justify-between px-6 py-6">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="text-sm font-semibold tracking-[0.2em] text-foreground">IGSEEK</span>
          </div>
          <button className="p-2 transition-opacity hover:opacity-70 text-foreground" onClick={() => setMenuOpen(false)} aria-label={t("Close menu")}>
            <X size={24} />
          </button>
        </div>
        <nav className="flex flex-1 flex-col items-center justify-center gap-8">
          {NAV.map((n, i) => (
            <button
              key={n.label}
              onClick={() => openTab(n.key)}
              className={`inline-flex items-center gap-2.5 text-2xl tracking-widest text-foreground transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                menuOpen ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
              }`}
              style={{ transitionDelay: menuOpen ? `${100 + i * 60}ms` : "0ms" }}
            >
              <span>{n.label}</span>
            </button>
          ))}
          <Link
            to="/app"
            onClick={() => setMenuOpen(false)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-foreground px-6 py-3 text-sm font-semibold tracking-wider text-background shadow-md hover:opacity-90"
          >
            <Play size={14} fill="currentColor" /> {t("GO TO CHAT")}
          </Link>

        </nav>
      </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </div>
    </DialogPrimitive.Root>
  );
}
