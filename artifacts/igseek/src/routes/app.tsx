import { createFileRoute } from "@tanstack/react-router";
import { Fragment, Suspense, lazy, createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { makeT, localeFor, readStoredLang, syncDocumentLang, useLang, type LangCode as I18nLang } from "@/lib/i18n";
import { useAutoResizeTextarea } from "@/hooks/useAutoResizeTextarea";
import { useVoiceInput } from "@/hooks/useVoiceInput";

import { firebaseClient as supabase, isEmbeddedWebView, waitForAuthProfileSetup } from "@/lib/firebase-service";
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
import { lovable } from "@/integrations/lovable";
import { AuthCard } from "@/components/auth/AuthCard";
import { LegalDocModal, type LegalDocType } from "@/components/auth/LegalDocModal";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import { sanitizeErrorForUser } from "@/lib/error-sanitizer";
import { useTheme, useAccent, applyAccent, getStoredTheme, ACCENT_PRESETS, type AccentId } from "@/lib/theme";
import {
  readFlowLibraryFiles,
  upsertFlowLibraryFiles,
  renameStoredFlowLibraryFile,
  deleteStoredFlowLibraryFile,
  replaceFlowLibraryFilesFromCloud,
  getFlowSessionId,
} from "@/lib/flow-library-store";
import {
  ensureAccountScope,
  clearLocalUserCaches,
  listCloudEngineProjectIds,
  loadCloudEngineProject,
  saveCloudEngineProject,
  deleteCloudEngineProject,
  deleteCloudAndLocalChat,
  subscribeCloudLibraryFiles,
  subscribeCloudChats,
  subscribeCloudProjects,
  subscribeCloudChatMessages,
  subscribeCloudEngineProjectIds,
  subscribeCloudEngineProject,
  subscribeCloudMemories,
  subscribeCloudChatMediaForLibrary,
  subscribeCloudSyncState,
  migrateLocalDataToCloud,
  forceCloudSync,
  unlinkProjectCloudAssets,
  createCloudMemory,
  updateCloudMemory,
  deleteCloudMemory,
  renameCloudChatMediaItem,
  deleteCloudChatMediaItem,
  type CloudChatMessageForLibrary,
  type CloudSyncState,
  type SyncedChatMessageRow,
} from "@/lib/cloud-sync";
import { compressBrowserImageDataUrl } from "@/lib/mime-utils";
import { toast } from "sonner";
import {
  FREE_MEMORY_LIMIT,
  PROMPT_LIMITS,
  type PromptReceipt,
  canUsePrompt,
  consumePrompt,
  ensureScopeResetTimestamp,
  formatRemainingReset,
  isUserProStatus,
  isWithinCancelRefundWindow,
  markScopeExhausted,
  readPromptSnapshot,
  refundPrompt,
  setUserProStatus,
  syncPromptUsageFromCloud,
  usePromptLimits,
} from "@/lib/prompt-limits";
import { getDeviceFingerprint } from "@/lib/device-fingerprint";
import {
  DEFAULT_FREE_SUBSCRIPTION,
  fetchSubscriptionStatus,
  getStoredSubscriptionProof,
  hasSeenRegistrationProOffer,
  markRegistrationProOfferSeen,
  readCachedSubscription,
  saveCachedSubscription,
  syncSubscriptionProofToProfileFallback,
  type ClientSubscriptionState,
} from "@/lib/subscription-client";
import { SubscriptionPanel } from "@/components/subscription/SubscriptionPanel";
import { RegistrationProOfferModal } from "@/components/subscription/RegistrationProOfferModal";
const AssistantPanel = lazy(() => import("@/components/assistant/AssistantPanel"));
import { applyAppRuntime, isApkRuntime, markRuntimeReady } from "@/lib/app-runtime";
import { ApkDock } from "@/components/apk/ApkDock";
import { ApkSettingsScreen } from "@/components/apk/ApkSettingsScreen";
import { ApkModelAgentSheet } from "@/components/apk/ApkModelAgentSheet";
import { LocalView } from "@/components/local/LocalView";

const TContext = createContext<(k: string) => string>((k) => k);
const useT = () => useContext(TContext);

import {
  ArrowUp,
  ArrowDown,
  Maximize2,
  Sparkles,
  TrendingUp,
  Users,
  Hash,
  Image as ImageIcon,
  Plus,
  Search,
  MessageSquare,
  BarChart3,
  Compass,
  Bookmark,
  Library,
  ChevronDown,
  ChevronLeft,
  Menu,
  Globe,
  Flame,
  ArrowUpRight,
  Lock,
  LogIn,
  X,
  Check,
  Code2,
  FileCode,
  Download,
  Terminal,
  Cpu,
  Sun,
  Moon,
  Languages,
  Brain,
  Zap,
  Loader2,
  Square,
  SquarePen,
  Bot,
  NotebookText,
  BookOpen,
  Trash2,
  Pencil,
  Save,
  Sparkle,
  ChartSpline,
  CodeXml,
  Route as RouteIcon,
  WandSparkles,
  Copy,
  Heart,
  FileText,
  MessageCircle,
  Paperclip,
  Mic,
  MicOff,
  Calendar as CalendarIcon,
  CheckSquare as CheckSquareIcon,
  Mail as MailIcon,
  Rocket,
  Folder,
  Play,
  RefreshCw,
  Monitor,
  Smartphone,
  ExternalLink,
  AlertTriangle,
  Workflow,
  AudioLines,
  PhoneCall,
  Radio,
  Volume2,
  Palette,
  Upload,
  Cloud,
  CloudOff,
  Crown,
  Bell,
  History as HistoryIcon,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import mermaid from "mermaid";

import logoAsset from "@/assets/igseek-logo.png";
import {
  listCalendarEvents,
  createCalendarEvent,
  updateCalendarEvent,
  deleteCalendarEvent,
  checkCalendarFreeBusy,
  saveLocalReminder,
  type CalendarEvent,
  type CalendarEventPayload,
} from "@/lib/google-calendar";
import {
  listGoogleTasks,
  createGoogleTask,
  updateGoogleTask,
  deleteGoogleTask,
  saveLocalTask,
  type GoogleTask,
} from "@/lib/google-tasks";
import {
  getCachedGmailToken,
  listGmailMessages,
  getGmailMessage,
  sendGmailMessage,
  trashGmailMessage,
  saveLocalEmail,
  connectGmail,
  type GmailMessageSummary,
} from "@/lib/gmail";
import {
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
} from "@/lib/google-workspace-auth";
import {
  getNotificationPermission,
  isPushNotificationSupported,
  isPushNotificationsEnabled,
  requestPushNotificationPermission,
  setPushNotificationsEnabled,
  startPushNotificationEngine,
  triggerOrSchedulePushNotification,
  type PushNotificationPayload,
} from "@/lib/notifications";
import { FlowView } from "@/components/flow/FlowView";
import { LibraryPickerModal } from "@/components/LibraryPickerModal";
import { ConfirmModal, type ConfirmDialogConfig } from "@/components/ConfirmModal";
import {
  addFileToUnifiedLibrary,
  buildChatLibraryPayload,
  collectLocalUnifiedLibrary,
  fetchUnifiedLibraryItems,
  toBase64DataUrlFromItem,
  type UnifiedLibraryItem,
} from "@/lib/unified-library";
import { LimitCooldownCard, type LimitCooldownPayload } from "@/components/ui/LimitCooldownCard";
import {
  LongTextButton,
  LongTextModal,
  countTextLines,
  isLongTextOverLimit,
  stripAttachmentsForLineCount,
} from "@/components/ui/LongTextModal";
import { AmbientMist, FogSweep, PortalRings } from "@/components/fx/FogSweep";
import { BlurWord, LetterReveal } from "@/components/fx/TextReveal";

export const Route = createFileRoute("/app")({
  head: () => ({
    meta: [
      { title: "IGseek App — AI chat" },
      { name: "description", content: "IGseek workspace: AI chat, projects, memory, and artifacts." },
      { property: "og:title", content: "IGseek App — AI chat" },
      { property: "og:description", content: "IGseek workspace: AI chat, projects, memory, and artifacts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

type TabId = "chat" | "flow" | "library" | "saved" | "engine" | "wave" | "local" | "docs";

const suggestions = [
  { icon: TrendingUp, label: "Analyze trends", hint: "in your niche this week", tag: "Trends" },
  { icon: Users, label: "Competitor audit", hint: "market signals & positioning", tag: "Research" },
  { icon: Hash, label: "Converting topics", hint: "for your next campaign", tag: "Growth" },
  { icon: ImageIcon, label: "Weekly plan", hint: "across formats and channels", tag: "Content" },
];

const navPrimary: { id: TabId; icon: typeof MessageSquare; label: string; soon?: boolean }[] = [
  { id: "chat", icon: MessageSquare, label: "Chat" },
  { id: "flow", icon: Workflow, label: "Flow" },
  { id: "library", icon: Library, label: "Library" },
  { id: "saved", icon: Bookmark, label: "Saved" },
  { id: "engine", icon: Code2, label: "Engine" },
  { id: "wave", icon: AudioLines, label: "Wave" },
  { id: "local", icon: Cpu, label: "Local" },
  { id: "docs", icon: FileCode, label: "Docs" },
];

type LangCode = I18nLang;
const LANGUAGES: { code: LangCode; label: string; native: string; flag: string }[] = [
  { code: "en", label: "English", native: "English", flag: "EN" },
  { code: "ru", label: "Russian", native: "Русский", flag: "RU" },
  { code: "es", label: "Spanish", native: "Español", flag: "ES" },
  { code: "fr", label: "French", native: "Français", flag: "FR" },
  { code: "ar", label: "Arabic", native: "العربية", flag: "AR" },
];

type ModelId = "instinct" | "chat" | "f1";
const MODELS: { id: ModelId; name: string; tag: string }[] = [
  { id: "instinct", name: "IGseek Instinct", tag: "Default" },
  { id: "chat", name: "IGseek Chat", tag: "Chat" },
  { id: "f1", name: "IGseek Flash", tag: "Fast" },
];

type AgentId = "universal" | "coder" | "hacker" | "mentor" | "psy" | "creative";
const AGENTS: { id: AgentId; name: string; tag: string; description: string }[] = [
  { id: "universal", name: "Universal", tag: "Default", description: "Universal IGseek assistant." },
  { id: "coder", name: "Coder", tag: "Dev", description: "Engineer: code, architecture, debugging." },
  { id: "hacker", name: "Hacker", tag: "Red team", description: "Offsec, reverse, low-level." },
  { id: "mentor", name: "Mentor", tag: "Teach", description: "Explains in layers with clear examples." },
  { id: "psy", name: "Psy", tag: "Analyst", description: "Direct psychological analysis without sugarcoating." },
  { id: "creative", name: "Creative", tag: "Idea", description: "Storytelling, copywriting, concepts." },
];

type Plan = "free" | "pro";
type User = { id: string; name: string; email: string; plan: Plan; since: string } | null;

type Artifact = {
  id: string;
  title: string;
  language: string;
  content: string;
  description?: string;
};

type GeneratedImage = {
  id: string;
  title: string;
  prompt: string;
  description?: string;
  dataUrl: string;
};

type WebImagePayload = {
  id: string;
  query: string;
  caption?: string;
  images: Array<{
    title: string;
    url: string;
    thumbnail?: string;
    source?: string;
  }>;
};

type ChatMessageVariant = {
  content: string;
  reasoning?: string;
  artifacts?: Artifact[];
  images?: GeneratedImage[];
  webImages?: WebImagePayload[];
  timestamp?: string;
  createdAt?: number;
};

const MAX_SAVED_VARIANTS = 10;

function compactVariantsForStorage(variants: ChatMessageVariant[]): ChatMessageVariant[] {
  const sliced = variants.slice(-MAX_SAVED_VARIANTS);
  const stripHeavyImages = (list: ChatMessageVariant[], keepLatestImages: boolean): ChatMessageVariant[] =>
    list.map((v, i) => {
      const isLast = i === list.length - 1;
      if (keepLatestImages && isLast) return v;
      if (!v.images?.some((img) => typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:"))) {
        return v;
      }
      return {
        ...v,
        images: v.images.map((img) =>
          typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:")
            ? { ...img, dataUrl: "" }
            : img,
        ),
      };
    });
  try {
    if (JSON.stringify(sliced).length <= 320_000) return sliced;
    return stripHeavyImages(sliced, true);
  } catch {
    return sliced;
  }
}

async function compressImageDataUrlIfNeeded(dataUrl: string, maxChars = 200_000): Promise<string> {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    !dataUrl ||
    !dataUrl.startsWith("data:image/") ||
    dataUrl.length <= maxChars
  ) {
    return dataUrl;
  }
  return new Promise<string>((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(dataUrl), 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const srcW = img.naturalWidth || img.width || 1024;
        const srcH = img.naturalHeight || img.height || 1024;
        const attempts: Array<{ maxDim: number; mime: string; quality: number }> = [
          { maxDim: 1024, mime: "image/webp", quality: 0.82 },
          { maxDim: 1024, mime: "image/jpeg", quality: 0.80 },
          { maxDim: 896, mime: "image/webp", quality: 0.74 },
          { maxDim: 896, mime: "image/jpeg", quality: 0.72 },
          { maxDim: 768, mime: "image/jpeg", quality: 0.65 },
        ];
        let best = dataUrl;
        for (const attempt of attempts) {
          const scale = Math.min(1, attempt.maxDim / Math.max(srcW, srcH));
          const w = Math.max(1, Math.round(srcW * scale));
          const h = Math.max(1, Math.round(srcH * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) break;
          ctx.drawImage(img, 0, 0, w, h);
          const candidate = canvas.toDataURL(attempt.mime, attempt.quality);
          if (candidate && candidate.startsWith("data:image/") && candidate.length < best.length) {
            best = candidate;
          }
          if (best.length <= maxChars) {
            break;
          }
        }
        resolve(best);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(dataUrl);
    };
    img.src = dataUrl;
  });
}

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  reasoning?: string;
  artifacts?: Artifact[];
  images?: GeneratedImage[];
  webImages?: WebImagePayload[];
  pendingImage?: {
    title: string;
    prompt: string;
  };
  imageFallbackNotice?: string;
  memorySaved?: boolean;
  variants?: ChatMessageVariant[];
  activeVariantIndex?: number;
  calendarEvents?: Array<CalendarEventPayload & { id?: string; action?: string; eventId?: string; query?: string }>;
  taskEvents?: Array<{ id?: string; action: string; title: string; notes?: string; due?: string; taskId?: string; taskListId?: string }>;
  gmailEvents?: Array<{
    id?: string;
    action: string;
    to?: string;
    subject?: string;
    body?: string;
    messageId?: string;
    query?: string;
    attachments?: Array<{ filename: string; mimeType?: string; dataUrl?: string }>;
  }>;
  notifications?: PushNotificationPayload[];
  refusals?: Array<{ id?: string; action: string; reason: string; alternative: string }>;
  tabTransitions?: Array<{
    id?: string;
    targetTab: "engine" | "flow" | "library" | "saved";
    title: string;
    reason: string;
    suggestedPrompt?: string;
  }>;
  limitCooldown?: LimitCooldownPayload;
};

const GUEST_ID = "guest";
const GUEST_KEY = "igseek:guest";
const GUEST_STORE_KEY = "igseek:guest-store";

type GuestStoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at?: string;
  reasoning?: string;
  artifacts?: Artifact[];
  images?: GeneratedImage[];
  webImages?: WebImagePayload[];
  calendarEvents?: CalendarEventPayload[];
  taskEvents?: ChatMessage["taskEvents"];
  gmailEvents?: ChatMessage["gmailEvents"];
  refusals?: ChatMessage["refusals"];
  tabTransitions?: ChatMessage["tabTransitions"];
  memorySaved?: boolean;
  variants?: ChatMessageVariant[];
  activeVariantIndex?: number;
  position: number;
};

type GuestStore = {
  chats: Array<{ id: string; title: string; updated_at: string; is_saved: boolean; project_id: string | null }>;
  messages: Record<string, GuestStoredMessage[]>;
};

/** Native shell: a collapsible "+" sheet. Web: a plain inline icon strip —
 *  a summary-less <details> would render the browser's default "Details" label. */
function ComposerToolsWrap({ className, children }: { className: string; children: React.ReactNode }) {
  return isApkRuntime()
    ? <details className={className}>{children}</details>
    : <div className={className}>{children}</div>;
}

function readGuestAccount(): { name: string; email: string } | null {
  try {
    const raw = window.localStorage.getItem(GUEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: string; email?: string };
    if (typeof parsed.name === "string" && parsed.name.trim()) {
      return { name: parsed.name.trim(), email: parsed.email?.trim() || "" };
    }
    return null;
  } catch {
    return null;
  }
}

function readGuestStore(): GuestStore {
  try {
    const raw = window.localStorage.getItem(GUEST_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as GuestStore;
      if (Array.isArray(parsed.chats) && parsed.messages && typeof parsed.messages === "object") {
        for (const [chatId, list] of Object.entries(parsed.messages)) {
          const seen = new Set<string>();
          parsed.messages[chatId] = (Array.isArray(list) ? list : []).filter((m) => {
            if (!m || typeof m.id !== "string" || seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
          });
        }
        return parsed;
      }
    }
  } catch {
  }
  return { chats: [], messages: {} };
}

function writeGuestStore(store: GuestStore) {
  try {
    window.localStorage.setItem(GUEST_STORE_KEY, JSON.stringify(store));
  } catch {
  }
}

const GUEST_PROJECTS_KEY = "igseek:guest-projects";
function readGuestProjects(): Array<{ id: string; name: string; updated_at: string }> {
  try {
    const raw = window.localStorage.getItem(GUEST_PROJECTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeGuestProjects(projects: Array<{ id: string; name: string; updated_at: string }>) {
  try {
    window.localStorage.setItem(GUEST_PROJECTS_KEY, JSON.stringify(projects));
  } catch {
  }
}

function Index() {
  const [input, setInput] = useState("");
  const [user, setUser] = useState<User>(null);
  const isGuest = user?.id === GUEST_ID;
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(() => new URLSearchParams(window.location.search).get("assistant") === "1");
  const [profileInitialTab, setProfileInitialTab] = useState<"settings" | "personalization" | "subscription" | "account">("settings");
  const openProfileTab = (nextTab: "settings" | "personalization" | "subscription" | "account" = "settings") => {
    setProfileInitialTab(nextTab);
    setProfileOpen(true);
  };
  useEffect(() => {
    const onOpenSub = () => {
      setProfileInitialTab("subscription");
      setProfileOpen(true);
    };
    window.addEventListener("igseek:open-subscription", onOpenSub);
    return () => window.removeEventListener("igseek:open-subscription", onOpenSub);
  }, []);
  const [subscriptionState, setSubscriptionState] = useState<ClientSubscriptionState>(DEFAULT_FREE_SUBSCRIPTION);
  const [showRegProOffer, setShowRegProOffer] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryPulse, setMemoryPulse] = useState(0);
  const [tab, setTab] = useState<TabId>("chat");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  /**
   * "browser" — the regular web UI, untouched.
   * "apk"     — the same build rendered inside the IGseek Android WebView; here we
   *             add the native-looking dock and safe-area chrome so the hand-off
   *             from the old native screens is invisible for the user.
   */
  const apkRuntime = isApkRuntime();
  const [apkDockEnabled, setApkDockEnabled] = useState(() => {
    try { return window.localStorage.getItem("igseek:apk:bottomDock") !== "0"; } catch { return true; }
  });

  useEffect(() => {
    applyAppRuntime();
    const applySavedLayout = () => {
      try {
        document.documentElement.classList.toggle("apk-compact-messages", window.localStorage.getItem("igseek:apk:compactDensity") === "1");
        setApkDockEnabled(window.localStorage.getItem("igseek:apk:bottomDock") !== "0");
      } catch {}
    };
    const onPreferenceChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string; value?: boolean }>).detail;
      if (detail?.key === "bottomDock") setApkDockEnabled(Boolean(detail.value));
      if (detail?.key === "compactDensity") document.documentElement.classList.toggle("apk-compact-messages", Boolean(detail.value));
    };
    applySavedLayout();
    window.addEventListener("igseek:apk-preferences-changed", onPreferenceChange);
    return () => window.removeEventListener("igseek:apk-preferences-changed", onPreferenceChange);
  }, []);

  useEffect(() => {
    if (!apkRuntime) return;
    const onTap = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("button, a, [role=button], [role=switch]")) return;
      try {
        if (window.localStorage.getItem("igseek:apk:haptics") !== "0") {
          navigator.vibrate?.(8);
        }
      } catch {}
    };
    document.addEventListener("pointerup", onTap, true);
    return () => document.removeEventListener("pointerup", onTap, true);
  }, [apkRuntime]);

  useEffect(() => {
    // Tell the native wrapper that the first frame is painted so it can fade its
    // splash out on top of an already rendered page (no white flash, no jump).
    const timer = window.setTimeout(() => markRuntimeReady(), 60);
    return () => window.clearTimeout(timer);
  }, [user]);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("igseek:sidebar_v2") === "1";
    } catch {
      return false;
    }
  });
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useTheme();
  const [accent, setAccent] = useAccent();
  const [needsAccentOnboarding, setNeedsAccentOnboarding] = useState(false);
  const pendingOnboardingUidRef = useRef<string | null>(null);
  const [lang, setLang] = useState<LangCode>("en");
  const [langOpen, setLangOpen] = useState(false);
  const [model, setModel] = useState<ModelId>("instinct");
  const [agent, setAgent] = useState<AgentId>("universal");
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [generatingChatIds, setGeneratingChatIds] = useState<Set<string>>(new Set());
  const generatingChatIdsRef = useRef<Set<string>>(generatingChatIds);
  generatingChatIdsRef.current = generatingChatIds;
  const [streamingMsgIds, setStreamingMsgIds] = useState<Set<string>>(new Set());
  const streamingMsgIdsRef = useRef<Set<string>>(streamingMsgIds);
  streamingMsgIdsRef.current = streamingMsgIds;
  const [engineGeneratingChatIds, setEngineGeneratingChatIds] = useState<Set<string>>(new Set());
  const [thinking, setThinking] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [councilMode, setCouncilMode] = useState(false);
  const [isEnhancingPrompt, setIsEnhancingPrompt] = useState(false);
  const backgroundJobsRef = useRef<
    Map<
      string,
      {
        chatId: string;
        controller: AbortController;
        baseMessages: ChatMessage[];
        assistantMsg: ChatMessage;
        assistantPosition: number;
        receipt?: PromptReceipt | null;
      }
    >
  >(new Map());
  const activeChatReceiptRef = useRef<PromptReceipt | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeChatIdRef.current = activeChatId;
    setShowScrollToBottom(false);
  }, [activeChatId, tab]);
  useEffect(() => {
    if (messages.length === 0) setShowScrollToBottom(false);
  }, [messages.length]);
  const isSending = Boolean(
    streamingMsgIds.size > 0 ||
    generatingChatIds.has("__pending__") ||
    (activeChatId && generatingChatIds.has(activeChatId)) ||
    messages.some((m) => streamingMsgIds.has(m.id)),
  );
  const [activeEngineChatId, setActiveEngineChatId] = useState<string | null>(null);
  const activeEngineChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeEngineChatIdRef.current = activeEngineChatId;
  }, [activeEngineChatId]);
  const [engineChatIds, setEngineChatIds] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem("igseek:engine_chat_ids");
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });

  const markEngineChatId = (id: string) => {
    setEngineChatIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const [chats, setChats] = useState<Array<{ id: string; title: string; updated_at: string; is_saved: boolean; project_id: string | null }>>([]);
  const activeChatTitle = useMemo(
    () => chats.find((c) => c.id === activeChatId)?.title || "",
    [chats, activeChatId],
  );
  const [chatsLoading, setChatsLoading] = useState(false);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [chatSearch, setChatSearch] = useState("");
  const [activeDrawerProjectId, setActiveDrawerProjectId] = useState<string | null>(null);
  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return chats.filter((chat) => {
      const matchesSearch = !q || chat.title.toLowerCase().includes(q);
      const matchesProject = !activeDrawerProjectId || chat.project_id === activeDrawerProjectId;
      return matchesSearch && matchesProject;
    });
  }, [chats, chatSearch, activeDrawerProjectId]);

  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const savingChatIdRef = useRef<string | null>(null);
  /**
   * Ids of messages that exist in the UI but are not (fully) persisted yet. The cloud/local
   * subscription must never drop them, otherwise the assistant bubble disappears mid-stream and the
   * reply only becomes visible after a page reload.
   */
  const pendingLocalMsgIdsRef = useRef<Set<string>>(new Set());
  /** Messages removed by the user (edit-rewind / delete): an aborted stream must not re-save them. */
  const discardedMsgIdsRef = useRef<Set<string>>(new Set());
  const [projects, setProjects] = useState<Array<{ id: string; name: string; updated_at: string }>>([]);

  const [gmailAuthOpen, setGmailAuthOpen] = useState(false);
  const [pendingGmailAction, setPendingGmailAction] = useState<{
    id?: string;
    action: string;
    to?: string;
    subject?: string;
    body?: string;
    attachments?: Array<{ filename: string; mimeType?: string; dataUrl?: string }>;
  } | null>(null);
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const libraryPickerCallbackRef = useRef<((item: UnifiedLibraryItem & { resolvedDataUrl?: string }) => void) | null>(null);
  const openLibraryPicker = (onSelect: (item: UnifiedLibraryItem & { resolvedDataUrl?: string }) => void) => {
    libraryPickerCallbackRef.current = onSelect;
    setLibraryPickerOpen(true);
  };
  const deletedChatIdsRef = useRef<Set<string>>(new Set());
  const deviceFpRef = useRef<string>("");
  const accessTokenRef = useRef<{ token: string; fetchedAt: number }>({ token: "", fetchedAt: 0 });
  const cachedUnifiedLibRef = useRef<{ items: UnifiedLibraryItem[]; fetchedAt: number }>({ items: [], fetchedAt: 0 });
  const [confirmConfig, setConfirmConfig] = useState<ConfirmDialogConfig | null>(null);

  useEffect(() => {
    setHydrated(true);
    const savedTheme = (window.localStorage.getItem("igseek:theme") as "dark" | "light" | null) ?? "light";
    const savedLang = (window.localStorage.getItem("igseek:lang") as LangCode | null) ?? "en";
    const savedModel = (window.localStorage.getItem("igseek:model") as ModelId | null);
    const savedAgent = (window.localStorage.getItem("igseek:agent") as AgentId | null) ?? "universal";
    setTheme(savedTheme);
    setLang(savedLang);
    syncDocumentLang(savedLang);
    if (savedModel) setModel(savedModel);
    setAgent(savedAgent);
    // Pre-warm hardware device fingerprint in background so sendChat never waits on canvas/WebGL/SHA-256
    void getDeviceFingerprint()
      .then((fp) => {
        if (fp) deviceFpRef.current = fp;
      })
      .catch(() => {});
    const onLibUpdated = () => {
      cachedUnifiedLibRef.current.fetchedAt = 0;
    };
    window.addEventListener("igseek:library-updated", onLibUpdated);
    return () => {
      window.removeEventListener("igseek:library-updated", onLibUpdated);
    };
  }, []);

  useEffect(() => {
    const onOpen = () => { setMemoryOpen(true); setMemoryPulse(0); };
    const onNav = (e: CustomEvent) => { if (e.detail) setTab(e.detail as TabId); };
    const onGmailAuth = (e: any) => {
      setPendingGmailAction(e?.detail || null);
      setGmailAuthOpen(true);
    };
    const onAccentOnboarding = (e: Event) => {
      const uid = (e as CustomEvent<{ uid?: string }>).detail?.uid;
      if (uid) pendingOnboardingUidRef.current = uid;
      setNeedsAccentOnboarding(true);
    };
    const onRegProOffer = () => {
      setShowRegProOffer(true);
    };
    window.addEventListener("igseek:open-memory", onOpen);
    window.addEventListener("igseek:navigate-tab" as any, onNav);
    window.addEventListener("igseek:open-gmail-auth" as any, onGmailAuth);
    window.addEventListener("igseek:accent-onboarding-required", onAccentOnboarding);
    window.addEventListener("igseek:registration-pro-offer", onRegProOffer);
    return () => {
      window.removeEventListener("igseek:open-memory", onOpen);
      window.removeEventListener("igseek:navigate-tab" as any, onNav);
      window.removeEventListener("igseek:open-gmail-auth" as any, onGmailAuth);
      window.removeEventListener("igseek:accent-onboarding-required", onAccentOnboarding);
      window.removeEventListener("igseek:registration-pro-offer", onRegProOffer);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("igseek:sidebar_v2", sidebarOpen ? "1" : "0");
    } catch {}
  }, [sidebarOpen]);

  const isJwtFresh = (tok: string): boolean => {
    try {
      const parts = tok.split(".");
      if (parts.length !== 3) return false;
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const json = JSON.parse(atob(b64)) as { exp?: number };
      if (typeof json.exp === "number") {
        return json.exp * 1000 - Date.now() > 180_000;
      }
      return true;
    } catch {
      return false;
    }
  };

  const getSubscriptionAuthToken = async (): Promise<string> => {
    const cached = accessTokenRef.current.token;
    if (cached && isJwtFresh(cached) && Date.now() - accessTokenRef.current.fetchedAt < 30 * 60 * 1000) {
      return cached;
    }
    try {
      const { data } = await supabase.auth.getSession();
      const tok = data.session?.access_token || "";
      if (tok) {
        accessTokenRef.current = { token: tok, fetchedAt: Date.now() };
      }
      return tok;
    } catch {
      return cached || "";
    }
  };

  const applySubscriptionState = (next: ClientSubscriptionState, uid?: string | null) => {
    setSubscriptionState(next);
    if (uid) {
      setUserProStatus(uid, Boolean(next.isPro));
      saveCachedSubscription(uid, next);
    }
    setUser((prev) => {
      if (!prev) return prev;
      const nextPlan: Plan = next.isPro ? "pro" : "free";
      return prev.plan === nextPlan ? prev : { ...prev, plan: nextPlan };
    });
  };

  const cloudMemoriesRef = useRef<
    Array<{ id: string; kind: string; content: string; attachmentName?: string; attachmentText?: string }>
  >([]);

  useEffect(() => {
    if (!user || isGuest || user.id === GUEST_ID || user.id.startsWith("local_")) {
      setSubscriptionState(DEFAULT_FREE_SUBSCRIPTION);
      if (user?.id) setUserProStatus(user.id, false);
      return;
    }

    let cancelled = false;
    const uid = user.id;

    // Immediately hydrate any valid cached Pro subscription so UI never flashes Free during 429/cold starts
    const cachedSub = readCachedSubscription(uid);
    if (cachedSub && cachedSub.isPro) {
      applySubscriptionState(cachedSub, uid);
    }

    try {
      const justRegistered = window.localStorage.getItem("igseek:just_registered_uid");
      if (justRegistered && (justRegistered === "1" || justRegistered === uid)) {
        window.localStorage.removeItem("igseek:just_registered_uid");
        if (!hasSeenRegistrationProOffer(uid)) {
          setShowRegProOffer(true);
        }
      }
    } catch {
      // ignore storage errors
    }

    let lastSubSyncAt = 0;
    let retryTimer: number | null = null;
    const syncSubscription = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSubSyncAt < 2 * 60 * 1000) return;
      lastSubSyncAt = now;
      try {
        let token = await getSubscriptionAuthToken();
        if (!token || cancelled) return;
        let status: ClientSubscriptionState;
        try {
          status = await fetchSubscriptionStatus(token, uid);
        } catch (err: any) {
          if (err?.status === 401 || String(err?.message || "").includes("(401)")) {
            accessTokenRef.current = { token: "", fetchedAt: 0 };
            token = await getSubscriptionAuthToken();
            if (!token || cancelled) return;
            status = await fetchSubscriptionStatus(token, uid);
          } else {
            throw err;
          }
        }
        if (cancelled) return;
        applySubscriptionState(status, uid);
        if (status.isPro && status.proof && readCachedSubscription(uid)?.needsProfileHeal) {
          void syncSubscriptionProofToProfileFallback(uid, status, { force: true, retries: 2 });
        }
      } catch {
        // Keep cached Pro state intact on transient 429/503/network errors and schedule 1 background retry
        if (!cancelled && retryTimer === null) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (!cancelled) void syncSubscription(true);
          }, 20_000);
        }
      }
    };

    void syncSubscription(true);

    const onFocus = () => {
      if (document.visibilityState === "visible") {
        void syncSubscription(false);
      }
    };
    const onSubUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ClientSubscriptionState | undefined>).detail;
      if (!cancelled && detail) {
        applySubscriptionState(detail, uid);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (!cancelled && e.key === `igseek:sub_cache_v1:${uid}`) {
        const updated = readCachedSubscription(uid);
        if (updated?.isPro) applySubscriptionState(updated, uid);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("igseek:subscription-updated", onSubUpdated);
    window.addEventListener("storage", onStorage);
    const periodicTimer = window.setInterval(() => {
      void syncSubscription(true);
    }, 10 * 60 * 1000);

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("igseek:subscription-updated", onSubUpdated);
      window.removeEventListener("storage", onStorage);
      window.clearInterval(periodicTimer);
    };
  }, [user?.id, isGuest]);

  useEffect(() => {
    return startPushNotificationEngine();
  }, []);

  useEffect(() => {
    if (!user || isGuest || user.id === GUEST_ID || user.id.startsWith("local_")) return;
    const uid = user.id;

    // Automatically migrate any pre-existing guest/local Projects, Chats, Messages,
    // Engine Projects, and Library Files into the signed-in Firebase account once.
    void migrateLocalDataToCloud(uid);

    const unsubLibrary = subscribeCloudLibraryFiles(uid, replaceFlowLibraryFilesFromCloud);
    const unsubChats = subscribeCloudChats(uid, (rows) => {
      const visible = rows.filter((c) => !deletedChatIdsRef.current.has(c.id));
      setChats(visible);
      const cloudEngineIds = visible
        .filter((c) => c.chat_type === "engine" || c.id.startsWith("engine-"))
        .map((c) => c.id);
      if (cloudEngineIds.length > 0) {
        setEngineChatIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const cid of cloudEngineIds) {
            if (!next.has(cid)) {
              next.add(cid);
              changed = true;
            }
          }
          if (!changed) return prev;
          try {
            window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next)));
          } catch {}
          return next;
        });
      }
      setChatsLoading(false);
    });
    const unsubProjects = subscribeCloudProjects(uid, (rows) => {
      setProjects(rows);
    });
    const unsubEngineIds = subscribeCloudEngineProjectIds(uid, (ids) => {
      if (ids.length === 0) return;
      setEngineChatIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const id of ids) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        if (!changed) return prev;
        try {
          window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next)));
        } catch {}
        return next;
      });
    });
    const unsubMemories = subscribeCloudMemories(uid, (rows) => {
      cloudMemoriesRef.current = rows.slice(0, 40).map((m) => ({
        id: m.id,
        kind: m.kind || "other",
        content: m.content || "",
        ...(m.attachment?.name ? { attachmentName: m.attachment.name } : {}),
        ...(m.attachment?.textContent ? { attachmentText: m.attachment.textContent.slice(0, 600) } : {}),
      }));
      try {
        window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
      } catch {}
    });
    return () => {
      cloudMemoriesRef.current = [];
      unsubLibrary();
      unsubChats();
      unsubProjects();
      unsubEngineIds();
      unsubMemories();
    };
  }, [user?.id, isGuest]);

  useEffect(() => {
    if (!user || isGuest || user.id === GUEST_ID || user.id.startsWith("local_") || !activeChatId) return;
    const chatId = activeChatId;
    const unsub = subscribeCloudChatMessages(user.id, chatId, (rows: SyncedChatMessageRow[]) => {
      if (activeChatIdRef.current !== chatId) return;
      if (
        savingChatIdRef.current === chatId ||
        backgroundJobsRef.current.has(chatId) ||
        generatingChatIdsRef.current.has(chatId) ||
        streamingMsgIdsRef.current.size > 0
      ) {
        return;
      }
      setMessages((prev) => {
        const prevById = new Map(prev.map((m) => [m.id, m]));
        const mergeImagesWithPrev = (
          incoming: GeneratedImage[] | undefined,
          existing: GeneratedImage[] | undefined,
        ): GeneratedImage[] | undefined => {
          const validExisting = existing?.filter(
            (img) => img && typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/") && img.dataUrl.length > 64,
          );
          if (!incoming || incoming.length === 0) {
            return validExisting && validExisting.length > 0 ? validExisting : incoming;
          }
          return incoming.map((img, idx) => {
            if (img && typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/") && img.dataUrl.length > 64) {
              return img;
            }
            const fallback =
              validExisting?.find((e) => e.id && img?.id && e.id === img.id) ||
              validExisting?.[idx];
            return fallback ? { ...img, dataUrl: fallback.dataUrl } : img;
          });
        };

        const mapped = rows.map((r) => {
          const prevMsg = prevById.get(r.id);
          const incomingImages = (r.images as GeneratedImage[] | null) ?? undefined;
          const mergedImages = mergeImagesWithPrev(incomingImages, prevMsg?.images);
          const incomingVariants = Array.isArray(r.variants) ? (r.variants as ChatMessageVariant[]) : undefined;
          const mergedVariants = incomingVariants
            ? incomingVariants.map((v, vIdx) => {
                const prevVar = prevMsg?.variants?.[vIdx];
                return {
                  ...v,
                  images: mergeImagesWithPrev(v.images, prevVar?.images),
                };
              })
            : prevMsg?.variants;
          return {
            id: r.id,
            role: r.role,
            content: r.content || prevMsg?.content || "",
            timestamp: formatMessageTimestamp(r.created_at),
            reasoning: r.reasoning ?? prevMsg?.reasoning ?? undefined,
            artifacts: (r.artifacts as Artifact[] | null) ?? prevMsg?.artifacts ?? undefined,
            images: mergedImages,
            webImages: (r.web_images as WebImagePayload[] | null) ?? prevMsg?.webImages ?? undefined,
            calendarEvents: (r.calendar_events as CalendarEventPayload[] | null) ?? prevMsg?.calendarEvents ?? undefined,
            taskEvents: (r.task_events as ChatMessage["taskEvents"] | null) ?? prevMsg?.taskEvents ?? undefined,
            gmailEvents: (r.gmail_events as ChatMessage["gmailEvents"] | null) ?? prevMsg?.gmailEvents ?? undefined,
            refusals: (r.refusals as ChatMessage["refusals"] | null) ?? prevMsg?.refusals ?? undefined,
            tabTransitions: (r.tab_transitions as ChatMessage["tabTransitions"] | null) ?? prevMsg?.tabTransitions ?? undefined,
            memorySaved: Boolean(r.memory_saved) || prevMsg?.memorySaved || undefined,
            variants: mergedVariants,
            activeVariantIndex:
              typeof r.active_variant_index === "number"
                ? r.active_variant_index
                : prevMsg?.activeVariantIndex,
          };
        });

        const mappedIds = new Set(mapped.map((m) => m.id));
        const pendingIds = pendingLocalMsgIdsRef.current;
        const liveStreamingIds = streamingMsgIdsRef.current;
        const unsyncedTail = prev.filter(
          (m) =>
            !mappedIds.has(m.id) &&
            (pendingIds.has(m.id) ||
              liveStreamingIds.has(m.id) ||
              m.images?.some((img) => typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/"))),
        );
        // Keep locally-streamed content if the stored copy is still behind (e.g. partial save).
        const reconciled = mapped.map((m) => {
          if (!pendingIds.has(m.id) && !liveStreamingIds.has(m.id)) return m;
          const local = prevById.get(m.id);
          if (!local) return m;
          return (local.content?.length ?? 0) >= (m.content?.length ?? 0) ? { ...m, ...local } : m;
        });
        return unsyncedTail.length > 0 ? [...reconciled, ...unsyncedTail] : reconciled;
      });
    });
    return () => {
      unsub();
    };
  }, [user?.id, activeChatId, isGuest]);

  const loadProfileRef = useRef<((authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }) => Promise<void>) | null>(null);

  const buildOptimisticUser = (authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }) => {
    const meta = (authUser.user_metadata ?? {}) as Record<string, string | undefined>;
    const fallbackName =
      meta.display_name ||
      meta.full_name ||
      meta.name ||
      (authUser.email ? authUser.email.split("@")[0] : "User");
    return {
      id: authUser.id,
      name: fallbackName,
      email: authUser.email ?? "",
      plan: "free" as Plan,
      since: new Date().toISOString(),
    };
  };

  const syncSessionNow = async (): Promise<boolean> => {
    try {
      const { data } = await Promise.race([
        supabase.auth.getSession(),
        new Promise<{ data: { session: null } }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), 4000),
        ),
      ]);
      if (data.session?.user) {
        if (data.session.access_token) {
          accessTokenRef.current = { token: data.session.access_token, fetchedAt: Date.now() };
        }
        const authUser = data.session.user;
        ensureAccountScope(authUser.id);
        setUser((prev) => (prev && prev.id === authUser.id ? prev : buildOptimisticUser(authUser)));
        setAuthReady(true);
        if (loadProfileRef.current) {
          await Promise.race([
            loadProfileRef.current(authUser),
            new Promise<void>((resolve) => setTimeout(resolve, 4000)),
          ]);
        }
        return true;
      }
    } catch {
      // keep fallback below
    }
    return false;
  };

  useEffect(() => {
    let cancelled = false;
    let inFlightUid: string | null = null;
    let inFlightPromise: Promise<void> | null = null;

    const withDeadline = <T,>(promise: PromiseLike<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([
        Promise.resolve(promise),
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const safetyReadyTimer = setTimeout(() => {
      if (!cancelled) {
        setPrefsHydrated(true);
        setAuthReady(true);
      }
    }, 6500);

    const loadProfile = async (authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }) => {
      if (inFlightUid === authUser.id && inFlightPromise) {
        await inFlightPromise;
        return;
      }
      inFlightUid = authUser.id;
      const run = (async () => {
        try {
          ensureAccountScope(authUser.id);
          try {
            window.localStorage.setItem("igseek:has_logged_in", "1");
          } catch {}
          if (cancelled) return;
          setUser((prev) => (prev && prev.id === authUser.id ? prev : buildOptimisticUser(authUser)));
          setNeedsAccentOnboarding((prev) => prev || pendingOnboardingUidRef.current === authUser.id);
          setAuthReady(true);

          await withDeadline(waitForAuthProfileSetup(), 2500, undefined);
          if (cancelled) return;

          const profileSelect =
            "display_name, plan, pro_lifetime, proLifetime, subscription_status, subscriptionStatus, subscription_txn_id, subscriptionTxnId, subscription_proof, subscriptionProof, subscription_expires_at, subscriptionExpiresAt, created_at, theme, lang, model, agent, ai_style, ai_creativity, ai_length, accent, needs_accent_onboarding, defaults_v2_migrated, prompt_usage, promptUsage";
          let profileTimedOut = false;
          const firstRes = await Promise.race([
            supabase.from("profiles").select(profileSelect).eq("id", authUser.id).maybeSingle(),
            new Promise<{ data: null; error?: any }>((resolve) =>
              setTimeout(() => {
                profileTimedOut = true;
                resolve({ data: null });
              }, 3500),
            ),
          ]);
          let profile = firstRes?.data ?? null;
          let profileErrored = Boolean(firstRes && "error" in firstRes && firstRes.error);
          if (!profile && !profileTimedOut && !profileErrored && !cancelled) {
            await new Promise((r) => setTimeout(r, 250));
            if (cancelled) return;
            const retryRes = await withDeadline(
              supabase.from("profiles").select(profileSelect).eq("id", authUser.id).maybeSingle(),
              2500,
              { data: null, error: null },
            );
            profile = retryRes?.data ?? null;
            profileErrored = Boolean(retryRes?.error);
          }
          if (cancelled) return;

          const meta = (authUser.user_metadata ?? {}) as Record<string, string | undefined>;
          const fallbackName =
            profile?.display_name ||
            meta.display_name ||
            meta.full_name ||
            meta.name ||
            (authUser.email ? authUser.email.split("@")[0] : "User");
          if (!profile && !profileTimedOut && !profileErrored) {
            // Never pass `plan: "free"` in merge insert here so a transient empty read can never downgrade an active Pro profile
            void supabase.from("profiles").insert({
              id: authUser.id,
              display_name: fallbackName,
              email: authUser.email ?? "",
              theme: "dark",
              lang: "en",
              accent: "default",
              defaults_v2_migrated: true,
              model: "instinct",
              agent: "universal",
            });
          }
          const cachedSubForUser = readCachedSubscription(authUser.id);
          const isLifetimeProfile = Boolean(profile?.pro_lifetime || profile?.proLifetime);
          const profileProof = profile?.subscription_proof || profile?.subscriptionProof || null;
          const profileExpIso = profile?.subscription_expires_at || profile?.subscriptionExpiresAt || null;
          const profileExpMs = profileExpIso ? Date.parse(profileExpIso) : 0;
          const hasUnexpiredProfileProof =
            typeof profileProof === "string" &&
            profileProof.includes(".") &&
            (!profileExpMs || profileExpMs > Date.now());
          const hasValidProfilePlan =
            isLifetimeProfile ||
            (profile?.plan === "pro" && (!profileExpMs || profileExpMs > Date.now()));
          if (
            !profileTimedOut &&
            !profileErrored &&
            cachedSubForUser?.isPro &&
            cachedSubForUser.proof &&
            (!profile ||
              profile.plan !== "pro" ||
              !profileProof ||
              profileProof !== cachedSubForUser.proof)
          ) {
            void syncSubscriptionProofToProfileFallback(authUser.id, cachedSubForUser, {
              force: true,
              retries: 2,
            });
          }
          const resolvedPlan: Plan =
            hasValidProfilePlan || hasUnexpiredProfileProof || cachedSubForUser?.isPro
              ? "pro"
              : "free";
          setUser({
            id: authUser.id,
            name: fallbackName,
            email: authUser.email ?? "",
            plan: resolvedPlan,
            since: profile?.created_at ?? new Date().toISOString(),
          });
          setNeedsAccentOnboarding(
            Boolean(profile?.needs_accent_onboarding) || pendingOnboardingUidRef.current === authUser.id,
          );
          setAuthReady(true);
          if (profile) {
            let dbTheme: "light" | "dark" = profile.theme === "light" ? "light" : "dark";
            let dbLang: LangCode = (profile.lang as LangCode) || "en";
            if (!profile.defaults_v2_migrated) {
              dbTheme = profile.theme === "light" ? "light" : getStoredTheme();
              dbLang = "en";
              void supabase
                .from("profiles")
                .update({ theme: dbTheme, lang: "en", defaults_v2_migrated: true, updated_at: new Date().toISOString() })
                .eq("id", authUser.id);
            }
            const dbModel = profile.model as ModelId;
            const dbAgent = profile.agent as AgentId;
            setTheme(dbTheme);
            setLang(dbLang);
            if (dbModel) setModel(dbModel);
            if (dbAgent) setAgent(dbAgent);
            if (typeof profile.ai_style === "string") {
              window.localStorage.setItem("igseek:ai_style", profile.ai_style);
            }
            if (typeof profile.ai_creativity === "string" && profile.ai_creativity) {
              window.localStorage.setItem("igseek:ai_creativity", profile.ai_creativity);
            }
            if (typeof profile.ai_length === "string" && profile.ai_length) {
              window.localStorage.setItem("igseek:ai_length", profile.ai_length);
            }
            const dbAccent = (profile.accent as AccentId | undefined) ?? "default";
            if (ACCENT_PRESETS.some((p) => p.id === dbAccent)) {
              setAccent(dbAccent);
              applyAccent(dbAccent, dbTheme);
            }
            syncPromptUsageFromCloud(authUser.id, profile.prompt_usage || profile.promptUsage);
          }
          setPrefsHydrated(true);
          void refreshChats(authUser.id);
          void refreshProjects(authUser.id);
          void listCloudEngineProjectIds(authUser.id).then((ids) => {
            if (cancelled || !ids.length) return;
            setEngineChatIds((prev) => {
              const next = new Set(prev);
              ids.forEach((id) => next.add(id));
              try {
                window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next)));
              } catch {}
              return next;
            });
          });
        } catch {
          if (!cancelled) {
            setUser((prev) => (prev && prev.id === authUser.id ? prev : buildOptimisticUser(authUser)));
            setPrefsHydrated(true);
            setAuthReady(true);
          }
        } finally {
          if (!cancelled) {
            setPrefsHydrated(true);
            setAuthReady(true);
          }
          if (inFlightUid === authUser.id) {
            inFlightUid = null;
            inFlightPromise = null;
          }
        }
      })();
      inFlightPromise = run;
      await run;
    };
    loadProfileRef.current = loadProfile;

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        if (session.access_token) {
          accessTokenRef.current = { token: session.access_token, fetchedAt: Date.now() };
        }
        setTimeout(() => void loadProfile(session.user), 0);
        return;
      }
      if (event === "SIGNED_OUT") {
        accessTokenRef.current = { token: "", fetchedAt: 0 };
        clearLocalUserCaches();
        try {
          window.localStorage.removeItem("igseek:has_logged_in");
        } catch {}
        setEngineChatIds(new Set());
        setActiveEngineChatId(null);
        pendingOnboardingUidRef.current = null;
        setNeedsAccentOnboarding(false);
        setUser(null);
        setChats([]);
        setProjects([]);
        setActiveChatId(null);
        setMessages([]);
        setPrefsHydrated(true);
        setAuthReady(true);
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        if (data.session?.user) {
          if (data.session.access_token) {
            accessTokenRef.current = { token: data.session.access_token, fetchedAt: Date.now() };
          }
          void loadProfile(data.session.user);
        } else {
          pendingOnboardingUidRef.current = null;
          setNeedsAccentOnboarding(false);
          setUser(null);
          setChats([]);
          setProjects([]);
          setPrefsHydrated(true);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setPrefsHydrated(true);
        setAuthReady(true);
      });

    return () => {
      cancelled = true;
      clearTimeout(safetyReadyTimer);
      loadProfileRef.current = null;
      sub.subscription.unsubscribe();
    };
  }, []);

  const refreshChats = async (uid?: string) => {
    const id = uid ?? user?.id;
    if (!id) return;
    if (id === GUEST_ID) {
      setChats(readGuestStore().chats);
      setChatsLoading(false);
      return;
    }
    setChatsLoading(true);
    const { data } = await supabase
      .from("chats")
      .select("id, title, updated_at, is_saved, project_id, chat_type")
      .eq("user_id", id)
      .order("updated_at", { ascending: false })
      .limit(200);
    const rows = ((data ?? []) as Array<ChatRow & { chat_type?: string }>).filter(
      (c) => !deletedChatIdsRef.current.has(c.id),
    );
    setChats(rows);
    const cloudEngineIds = rows
      .filter((c) => c.chat_type === "engine" || c.id.startsWith("engine-"))
      .map((c) => c.id);
    if (cloudEngineIds.length > 0) {
      setEngineChatIds((prev) => {
        const next = new Set(prev);
        cloudEngineIds.forEach((cid) => next.add(cid));
        try {
          window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next)));
        } catch {}
        return next;
      });
    }
    setChatsLoading(false);
  };

  const refreshProjects = async (uid?: string) => {
    const id = uid ?? user?.id;
    if (!id) return;
    if (id === GUEST_ID || isGuest) {
      setProjects(readGuestProjects());
      return;
    }
    const { data } = await supabase
      .from("projects")
      .select("id, name, updated_at")
      .eq("user_id", id)
      .order("updated_at", { ascending: false });
    setProjects(data ?? []);
  };

  const toggleSaveChat = async (chatId: string, next: boolean) => {
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, is_saved: next } : c)));
    if (isGuest) {
      const store = readGuestStore();
      store.chats = store.chats.map((c) => (c.id === chatId ? { ...c, is_saved: next } : c));
      writeGuestStore(store);
      return;
    }
    await supabase.from("chats").update({ is_saved: next }).eq("id", chatId);
  };

  const assignChatToProject = async (chatId: string, projectId: string | null) => {
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, project_id: projectId } : c)));
    if (isGuest || user?.id === GUEST_ID) {
      const store = readGuestStore();
      store.chats = store.chats.map((c) => (c.id === chatId ? { ...c, project_id: projectId } : c));
      writeGuestStore(store);
      return;
    }
    await supabase.from("chats").update({ project_id: projectId, updated_at: new Date().toISOString() }).eq("id", chatId);
  };

  const createProject = async (name: string): Promise<ProjectRow | null> => {
    const clean = name.trim().slice(0, 80) || "Untitled project";
    const now = new Date().toISOString();
    if (isGuest || user?.id === GUEST_ID) {
      const p: ProjectRow = {
        id: `proj-${Date.now()}`,
        name: clean,
        updated_at: now,
      };
      const list = [p, ...readGuestProjects()];
      writeGuestProjects(list);
      setProjects(list);
      return p;
    }
    if (!user) return null;
    const { data } = await supabase
      .from("projects")
      .insert({ user_id: user.id, name: clean, created_at: now, updated_at: now })
      .select("id, name, updated_at")
      .maybeSingle();
    if (data) setProjects((prev) => [data, ...prev]);
    return data;
  };

  const renameProject = async (projectId: string, name: string) => {
    const clean = name.trim().slice(0, 80) || "Untitled project";
    const now = new Date().toISOString();
    setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, name: clean, updated_at: now } : p)));
    if (isGuest || user?.id === GUEST_ID) {
      const list = readGuestProjects().map((p) => (p.id === projectId ? { ...p, name: clean, updated_at: now } : p));
      writeGuestProjects(list);
      return;
    }
    await supabase.from("projects").update({ name: clean, updated_at: now }).eq("id", projectId);
  };

  const deleteProject = async (projectId: string) => {
    const affectedChats = chats.filter((c) => c.project_id === projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    setChats((prev) => prev.map((c) => (c.project_id === projectId ? { ...c, project_id: null } : c)));
    if (isGuest || user?.id === GUEST_ID) {
      const list = readGuestProjects().filter((p) => p.id !== projectId);
      writeGuestProjects(list);
      const store = readGuestStore();
      store.chats = store.chats.map((c) => (c.project_id === projectId ? { ...c, project_id: null } : c));
      writeGuestStore(store);
      return;
    }
    await supabase.from("projects").delete().eq("id", projectId);
    for (const c of affectedChats) {
      void supabase.from("chats").update({ project_id: null, updated_at: new Date().toISOString() }).eq("id", c.id);
    }
    if (user?.id && !user.id.startsWith("local_")) {
      void unlinkProjectCloudAssets(user.id, projectId);
    }
  };

  const createEngineChatInProject = async (projectId: string) => {
    const newEngineId = `engine-${Date.now()}`;
    const project = projects.find((p) => p.id === projectId);
    const title = project ? `${project.name} · Engine` : t("Engine project");
    const now = new Date().toISOString();

    markEngineChatId(newEngineId);

    const newChat: ChatRow = {
      id: newEngineId,
      title,
      updated_at: now,
      is_saved: false,
      project_id: projectId,
    };

    setChats((prev) => [newChat, ...prev]);

    if (isGuest || user?.id === GUEST_ID) {
      const store = readGuestStore();
      store.chats = [newChat, ...store.chats];
      store.messages[newEngineId] = [];
      writeGuestStore(store);
    } else if (user) {
      await supabase.from("chats").insert({
        id: newEngineId,
        title,
        user_id: user.id,
        project_id: projectId,
        chat_type: "engine",
        updated_at: now,
      });
      void saveCloudEngineProject(user.id, {
        id: newEngineId,
        title,
        projectId,
        activeFile: "src/App.tsx",
        files: INITIAL_ENGINE_FILES,
        chatMessages: INITIAL_ENGINE_MESSAGES,
      });
    }

    setActiveEngineChatId(newEngineId);
    setTab("engine");
  };

  const createRegularChatInProject = async (projectId: string) => {
    const newChatId = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = t("New chat");

    const newChat: ChatRow = {
      id: newChatId,
      title,
      updated_at: now,
      is_saved: false,
      project_id: projectId,
    };

    setChats((prev) => [newChat, ...prev]);
    setActiveChatId(newChatId);
    setMessages([]);

    if (isGuest || user?.id === GUEST_ID) {
      const store = readGuestStore();
      store.chats = [newChat, ...store.chats];
      store.messages[newChatId] = [];
      writeGuestStore(store);
    } else if (user) {
      await supabase.from("chats").insert({
        id: newChatId,
        title,
        user_id: user.id,
        project_id: projectId,
        chat_type: "chat",
        updated_at: now,
      });
    }

    setTab("chat");
  };

  const syncComposerHeight = useAutoResizeTextarea(composerRef, input, {
    maxViewportFraction: 0.45,
    maxHeightPx: 184,
    deps: [tab, messages.length > 0],
  });

  useEffect(() => {
    if (!hydrated) return;
    syncDocumentLang(lang);
    window.localStorage.setItem("igseek:lang", lang);
    window.dispatchEvent(new Event("igseek:lang-change"));
  }, [lang, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem("igseek:model", model);
  }, [model, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem("igseek:agent", agent);
  }, [agent, hydrated]);

  const syncedPrefsSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || !prefsHydrated || isGuest) {
      syncedPrefsSignatureRef.current = null;
      return;
    }
    const uid = user.id;
    const signature = `${uid}|${theme}|${accent}|${lang}|${model}|${agent}`;
    if (syncedPrefsSignatureRef.current === null) {
      // Seed signature right after hydration so initial load does not burn a Firestore write
      syncedPrefsSignatureRef.current = signature;
      return;
    }
    if (syncedPrefsSignatureRef.current === signature) return;
    syncedPrefsSignatureRef.current = signature;
    const handle = setTimeout(() => {
      void supabase
        .from("profiles")
        .update({ theme, accent, lang, model, agent, updated_at: new Date().toISOString() })
        .eq("id", uid);
    }, 400);
    return () => clearTimeout(handle);
  }, [user, prefsHydrated, isGuest, theme, accent, lang, model, agent]);

  const requireAuth = (fn?: () => void) => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    fn?.();
  };

  const signOut = async () => {
    if (isGuest) {
      window.localStorage.removeItem(GUEST_KEY);
      setUser(null);
      setChats([]);
      setProjects([]);
      setActiveChatId(null);
      setMessages([]);
      setProfileOpen(false);
      return;
    }
    await supabase.auth.signOut();
    clearLocalUserCaches();
    try {
      window.localStorage.removeItem("igseek:has_logged_in");
    } catch {}
    setEngineChatIds(new Set());
    setActiveEngineChatId(null);
    setUser(null);
    setProfileOpen(false);
  };

  const updateUser = async (patch: Partial<NonNullable<User>>) => {
    if (!user) return;
    const next = { ...user, ...patch };
    setUser(next);
    if (patch.plan) {
      await supabase.from("profiles").update({ plan: patch.plan }).eq("id", user.id);
    }
    if (patch.name) {
      await supabase.from("profiles").update({ display_name: patch.name }).eq("id", user.id);
    }
  };

  const handleAuthed = () => {
    setAuthOpen(false);
  };

  const isAuthed = !!user;
  const isLocked = false;
  const usageUid = user && !isGuest && user.id !== GUEST_ID ? user.id : "guest";
  const t = useMemo(() => makeT(lang), [lang]);
  const chatVoice = useVoiceInput({
    value: input,
    onChange: setInput,
    locale: localeFor(lang),
    t,
    onBeforeStart: () => {
      if (!isAuthed) { setAuthOpen(true); return false; }
      if (isLocked) { setProfileOpen(true); return false; }
      return true;
    },
  });

  const waveDictationDraftRef = useRef<string | null>(null);
  const sendChatRef = useRef<(text: string) => Promise<boolean>>(async () => false);
  const [waveReplyPending, setWaveReplyPending] = useState(false);
  useEffect(() => {
    if (tab !== "wave") {
      waveDictationDraftRef.current = null;
      return;
    }
    const originalDraft = waveDictationDraftRef.current;
    if (originalDraft === null || chatVoice.isRecording || chatVoice.isTranscribing) return;
    waveDictationDraftRef.current = null;
    if (input.trim() && input.trim() !== originalDraft.trim()) {
      void sendChatRef.current(input.trim()).then(setWaveReplyPending);
    }
  }, [tab, chatVoice.isRecording, chatVoice.isTranscribing, input, lang]);

  type ChatAttachmentItem = {
    id: string;
    kind: "image" | "file";
    name: string;
    mimeType: string;
    sizeLabel: string;
    dataUrl: string;
    parsedContent?: string;
    parsing?: boolean;
  };
  const [attachments, setAttachments] = useState<ChatAttachmentItem[]>([]);
  const [composerLongTextOpen, setComposerLongTextOpen] = useState(false);
  const removeAttachment = (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id));

  const formatFileSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const attachFiles = async (files: File[]) => {
    if (!files.length) return;
    if (!isAuthed) { setAuthOpen(true); return; }
    if (isLocked) { setProfileOpen(true); return; }
    const MAX = 200 * 1024 * 1024;
    const IMG_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "heic", "heif", "ico"]);
    for (const file of files.slice(0, 8)) {
      if (file.size > MAX) {
        toast.error(t("File is too large") + " (max 200MB)");
        continue;
      }
      void addFileToUnifiedLibrary(file, { taskTitle: file.name }).catch(() => {});
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const sizeLabel = formatFileSize(file.size);
      if (file.type.startsWith("image/") || IMG_EXT.has(ext)) {
        try {
          const dataUrl = await readFileAsDataURL(file);
          const safeUrl = await normalizeImageForModel(dataUrl);
          const mime = (safeUrl.startsWith("data:") ? safeUrl.slice(5, safeUrl.indexOf(";")) : file.type) || "image/png";
          setAttachments((prev) =>
            prev.length >= 8
              ? prev
              : [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: "image",
                    name: file.name || "image.png",
                    mimeType: mime,
                    sizeLabel,
                    dataUrl: safeUrl,
                  },
                ],
          );
        } catch {
        }
        continue;
      }

      const attachmentId = crypto.randomUUID();
      setAttachments((prev) =>
        prev.length >= 8
          ? prev
          : [
              ...prev,
              {
                id: attachmentId,
                kind: "file",
                name: file.name,
                mimeType: file.type || "application/octet-stream",
                sizeLabel,
                dataUrl: "",
                parsing: true,
              },
            ],
      );

      void (async () => {
        try {
          const [{ parseAttachment }, rawDataUrl] = await Promise.all([
            import("@/lib/file-parsers"),
            file.size <= 15 * 1024 * 1024 ? readFileAsDataURL(file).catch(() => "") : Promise.resolve(""),
          ]);
          const res = await parseAttachment(file);
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === attachmentId
                ? { ...a, dataUrl: rawDataUrl, parsedContent: res.content, parsing: false }
                : a,
            ),
          );
        } catch (err: any) {
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === attachmentId
                ? {
                    ...a,
                    parsedContent: `[Attachment] **${file.name}** (${sizeLabel}) — failed to read: ${err?.message || String(err)}`,
                    parsing: false,
                  }
                : a,
            ),
          );
        }
      })();
    }
  };

  useEffect(() => {
    if (stickToBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages]);

  const stopStreaming = () => {
    const activeMessageIds = new Set(messages.map((m) => m.id));
    const matchedKeys: string[] = [];

    for (const [key, job] of backgroundJobsRef.current.entries()) {
      if (
        (activeChatId && key === activeChatId) ||
        key === "__pending__" ||
        streamingMsgIds.has(job.assistantMsg.id) ||
        activeMessageIds.has(job.assistantMsg.id)
      ) {
        matchedKeys.push(key);
      }
    }

    if (matchedKeys.length > 0) {
      let refundedOnce = false;
      const stoppedAssistantIds = new Set<string>();

      for (const key of matchedKeys) {
        const job = backgroundJobsRef.current.get(key);
        if (!job) continue;
        const receipt = job.receipt ?? activeChatReceiptRef.current;
        if (!refundedOnce && isWithinCancelRefundWindow(receipt) && refundPrompt(receipt)) {
          refundedOnce = true;
          toast.info(t("Request cancelled within 5s — prompt refunded."));
        }
        if (activeChatReceiptRef.current === receipt) {
          activeChatReceiptRef.current = null;
        }
        job.assistantMsg.pendingImage = undefined;
        stoppedAssistantIds.add(job.assistantMsg.id);
        job.controller.abort();
        backgroundJobsRef.current.delete(key);
      }

      setMessages((prev) =>
        prev.map((m) =>
          stoppedAssistantIds.has(m.id) ? { ...m, pendingImage: undefined } : m,
        ),
      );
      setStreamingMsgIds((prev) => {
        const next = new Set(prev);
        for (const id of stoppedAssistantIds) next.delete(id);
        return next;
      });
      setGeneratingChatIds((prev) => {
        const next = new Set(prev);
        if (activeChatId) next.delete(activeChatId);
        for (const key of matchedKeys) {
          if (key !== "__pending__") next.delete(key);
        }
        return next;
      });
    } else if (activeChatReceiptRef.current) {
      const receipt = activeChatReceiptRef.current;
      activeChatReceiptRef.current = null;
      if (isWithinCancelRefundWindow(receipt) && refundPrompt(receipt)) {
        toast.info(t("Request cancelled within 5s — prompt refunded."));
      }
    }
  };

  const newChat = () => {
    setMessages([]);
    setInput("");
    setAttachments([]);
    setActiveChatId(null);
    activeChatIdRef.current = null;
  };

  const formatMessageTimestamp = (raw?: string | null): string => {
    if (raw) {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" });
      }
    }
    return "";
  };

  const loadChat = async (chatId: string) => {
    if (!user || chatId === activeChatId) return;
    setActiveChatId(chatId);
    activeChatIdRef.current = chatId;
    setAttachments([]);

    const activeJob = backgroundJobsRef.current.get(chatId);
    if (activeJob) {
      setMessages([...activeJob.baseMessages, activeJob.assistantMsg]);
      setTab("chat");
      return;
    }

    setMessages([]);
    if (isGuest) {
      const stored = readGuestStore().messages[chatId] ?? [];
      setMessages(
        stored.map((r) => ({
          id: r.id,
          role: r.role,
          content: r.content ?? "",
          timestamp: formatMessageTimestamp(r.created_at),
          reasoning: r.reasoning ?? undefined,
          artifacts: r.artifacts ?? undefined,
          images: r.images ?? undefined,
          webImages: r.webImages ?? undefined,
          calendarEvents: r.calendarEvents ?? undefined,
          taskEvents: r.taskEvents ?? undefined,
          gmailEvents: r.gmailEvents ?? undefined,
          refusals: r.refusals ?? undefined,
          tabTransitions: r.tabTransitions ?? undefined,
          memorySaved: r.memorySaved ?? undefined,
          variants: Array.isArray(r.variants) ? r.variants : undefined,
          activeVariantIndex: typeof r.activeVariantIndex === "number" ? r.activeVariantIndex : undefined,
        })),
      );
      setTab("chat");
      return;
    }
    const { data, error: loadErr } = await supabase
      .from("chat_messages")
      .select("id, role, content, reasoning, artifacts, images, web_images, calendar_events, task_events, gmail_events, refusals, tab_transitions, memory_saved, variants, active_variant_index, created_at, position")
      .eq("user_id", user.id)
      .eq("chat_id", chatId)
      .order("position", { ascending: true });
    if (loadErr) {
      console.error("Failed to load chat messages from cloud:", loadErr);
    }
    if (data) {
      setMessages(
        data.map((r: any) => ({
          id: r.id,
          role: r.role as "user" | "assistant",
          content: r.content ?? "",
          timestamp: formatMessageTimestamp(r.created_at || r.createdAt),
          reasoning: r.reasoning ?? undefined,
          artifacts: (r.artifacts as Artifact[] | null) ?? undefined,
          images: (r.images as GeneratedImage[] | null) ?? undefined,
          webImages: (r.web_images as WebImagePayload[] | null) ?? undefined,
          calendarEvents: (r.calendar_events as CalendarEventPayload[] | null) ?? undefined,
          taskEvents: (r.task_events as ChatMessage["taskEvents"] | null) ?? undefined,
          gmailEvents: (r.gmail_events as ChatMessage["gmailEvents"] | null) ?? undefined,
          refusals: (r.refusals as ChatMessage["refusals"] | null) ?? undefined,
          tabTransitions: (r.tab_transitions as ChatMessage["tabTransitions"] | null) ?? undefined,
          memorySaved: Boolean(r.memory_saved) || undefined,
          variants: Array.isArray(r.variants) ? (r.variants as ChatMessageVariant[]) : undefined,
          activeVariantIndex: typeof (r.active_variant_index ?? r.activeVariantIndex) === "number" ? (r.active_variant_index ?? r.activeVariantIndex) : undefined,
        })),
      );
    }
    setTab("chat");
  };

  const deleteChat = async (chatId: string) => {
    if (!user) return;
    deletedChatIdsRef.current.add(chatId);

    const activeJob = backgroundJobsRef.current.get(chatId);
    if (activeJob) {
      activeJob.controller.abort();
      backgroundJobsRef.current.delete(chatId);
      setGeneratingChatIds((prev) => {
        const next = new Set(prev);
        next.delete(chatId);
        return next;
      });
    }
    if (engineChatIds.has(chatId)) {
      setEngineChatIds((prev) => {
        const next = new Set(prev);
        next.delete(chatId);
        try { window.localStorage.setItem("igseek:engine_chat_ids", JSON.stringify(Array.from(next))); } catch {}
        return next;
      });
      if (activeEngineChatId === chatId) {
        setActiveEngineChatId(null);
      }
    }

    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChatId === chatId) {
      setActiveChatId(null);
      activeChatIdRef.current = null;
      setMessages([]);
    }

    const res = await deleteCloudAndLocalChat(user.id, chatId);
    if (!res.ok) {
      deletedChatIdsRef.current.delete(chatId);
      void refreshChats(user.id);
      toast.error(t("Failed to delete chat from cloud"));
      return;
    }
    toast.success(t("Chat deleted"));
  };

  const renameChat = async (chatId: string, title: string) => {
    const clean = title.trim().slice(0, 120);
    if (!clean) {
      toast.error(t("Chat name cannot be empty"));
      return false;
    }
    const previous = chats.find((c) => c.id === chatId)?.title || "";
    const now = new Date().toISOString();
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: clean, updated_at: now } : c)));
    if (isGuest || user?.id === GUEST_ID) {
      const store = readGuestStore();
      store.chats = store.chats.map((c) => (c.id === chatId ? { ...c, title: clean, updated_at: now } : c));
      writeGuestStore(store);
      return true;
    }
    const { error } = await supabase.from("chats").update({ title: clean, updated_at: now }).eq("id", chatId);
    if (error) {
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: previous } : c)));
      toast.error(t("Could not save chat name"));
      return false;
    }
    toast.success(t("Chat renamed"));
    return true;
  };

  const runAssistantTurn = async (
    baseMessages: ChatMessage[],
    chatId: string | null,
    assistantMsg: ChatMessage,
    assistantPosition: number,
    sentAttachments: Array<{ name: string; dataUrl: string; mimeType?: string; kind?: string; parsedContent?: string }> = [],
    receipt: PromptReceipt | null = null,
    chatEnsureMeta?: { title: string; userMsg?: ChatMessage; userPosition?: number },
    preSavePromise?: Promise<void>,
    regenMeta?: { previousVariants: ChatMessageVariant[]; isProVariants: boolean },
  ) => {
    const controller = new AbortController();
    const currentAssistantMsg: ChatMessage = { ...assistantMsg };
    const jobKey = chatId ?? "__pending__";

    pendingLocalMsgIdsRef.current.add(assistantMsg.id);
    streamingMsgIdsRef.current = new Set(streamingMsgIdsRef.current).add(assistantMsg.id);
    setStreamingMsgIds((prev) => new Set(prev).add(assistantMsg.id));
    backgroundJobsRef.current.set(jobKey, {
      chatId: jobKey,
      controller,
      baseMessages,
      assistantMsg: currentAssistantMsg,
      assistantPosition,
      receipt,
    });
    if (chatId) {
      setGeneratingChatIds((prev) => new Set(prev).add(chatId));
    }

    let rafFlushId: number | null = null;
    let flushedFirstToken = false;
    const flushLiveUiNow = () => {
      if (rafFlushId !== null) {
        cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      const job = backgroundJobsRef.current.get(jobKey);
      if (job) job.assistantMsg = { ...currentAssistantMsg };
      if (activeChatIdRef.current === chatId) {
        setMessages((prev) => {
          let found = false;
          const next = prev.map((m) => {
            if (m.id !== assistantMsg.id) return m;
            found = true;
            return { ...currentAssistantMsg };
          });
          // The bubble could have been dropped by a concurrent storage snapshot — re-attach it
          // instead of silently streaming into nowhere (reply visible only after reload).
          if (found || discardedMsgIdsRef.current.has(assistantMsg.id)) return next;
          return [...next, { ...currentAssistantMsg }];
        });
      }
    };
    const updateLiveUi = (immediate = false) => {
      const job = backgroundJobsRef.current.get(jobKey);
      if (job) job.assistantMsg = { ...currentAssistantMsg };
      if (immediate || !flushedFirstToken || typeof requestAnimationFrame !== "function") {
        flushedFirstToken = true;
        flushLiveUiNow();
        return;
      }
      if (rafFlushId === null) {
        rafFlushId = requestAnimationFrame(() => {
          rafFlushId = null;
          flushLiveUiNow();
        });
      }
    };

    try {
      const cachedTok = accessTokenRef.current;
      const hasFreshCachedToken = Boolean(cachedTok.token) && Date.now() - cachedTok.fetchedAt < 45 * 60_000;
      if (cachedTok.token && !hasFreshCachedToken) {
        // Refresh stale token asynchronously in background without delaying this chat request
        void supabase.auth.getSession()
          .then(({ data }) => {
            if (data.session?.access_token) {
              accessTokenRef.current = { token: data.session.access_token, fetchedAt: Date.now() };
            }
          })
          .catch(() => {});
      }
      const [resolvedToken, deviceFp] = await Promise.all([
        cachedTok.token
          ? Promise.resolve(cachedTok.token)
          : Promise.race([
              supabase.auth.getSession().then(({ data }) => {
                const tok = data.session?.access_token ?? "";
                if (tok) accessTokenRef.current = { token: tok, fetchedAt: Date.now() };
                return tok;
              }),
              new Promise<string>((resolve) => setTimeout(() => resolve(""), 250)),
            ]).catch(() => ""),
        deviceFpRef.current
          ? Promise.resolve(deviceFpRef.current)
          : Promise.race([
              getDeviceFingerprint()
                .then((fp) => {
                  if (fp) deviceFpRef.current = fp;
                  return fp;
                })
                .catch(() => ""),
              new Promise<string>((resolve) => setTimeout(() => resolve(""), 150)),
            ]),
      ]);
      const accessToken = resolvedToken || undefined;
      const imageSnap = readPromptSnapshot(usageUid);
      const filteredHistory = baseMessages.filter(
        (m) =>
          !m.limitCooldown &&
          !(
            m.role === "assistant" &&
            typeof m.content === "string" &&
            m.content.startsWith("⚠️ ") &&
            (m.content.includes("stream error") ||
              m.content.includes("Failed to fetch") ||
              m.content.includes("Попробуйте ещё раз") ||
              m.content.includes("Something went wrong") ||
              m.content.includes("Failed to get a response"))
          ),
      );
      let previousGeneratedImage: { dataUrl: string; messageIndex: number } | undefined;
      for (let i = filteredHistory.length - 1; i >= 0; i -= 1) {
        const imgs = filteredHistory[i].images;
        if (imgs && imgs.length > 0) {
          const lastImg = imgs[imgs.length - 1];
          if (lastImg?.dataUrl?.startsWith("data:image/")) {
            previousGeneratedImage = { dataUrl: lastImg.dataUrl, messageIndex: i };
            break;
          }
        }
      }
      const recentUserTextForPayload = filteredHistory
        .slice(-3)
        .map((m) => (typeof m.content === "string" ? m.content.slice(0, 600) : ""))
        .join("\n");
      const wantsFullLibraryPayload =
        sentAttachments.length > 0 ||
        /(library|библиотек|файл|документ|отч[её]т|презентац|таблиц|pdf|doc|docx|ppt|pptx|xls|xlsx|rtf|odt|архив|zip|письм|почт|gmail|email|отправ|прикреп|прочитай|изучи|запомн|что там)/i.test(
          recentUserTextForPayload,
        );
      let chatLibraryPayload: ReturnType<typeof buildChatLibraryPayload> = [];
      if (wantsFullLibraryPayload) {
        const localUnified = collectLocalUnifiedLibrary({ userId: user?.id, chats, projects });
        const seenLibKeys = new Set(localUnified.map((i) => `${i.name.toLowerCase()}::${i.source}`));
        const unifiedLibItems = [...localUnified];
        for (const cachedItem of cachedUnifiedLibRef.current.items) {
          const k = `${cachedItem.name.toLowerCase()}::${cachedItem.source}`;
          if (!seenLibKeys.has(k)) {
            seenLibKeys.add(k);
            unifiedLibItems.push(cachedItem);
          }
        }
        if (Date.now() - cachedUnifiedLibRef.current.fetchedAt > 60_000) {
          cachedUnifiedLibRef.current.fetchedAt = Date.now();
          void fetchUnifiedLibraryItems({ userId: user?.id, chats, projects })
            .then((fresh) => {
              cachedUnifiedLibRef.current = { items: fresh, fetchedAt: Date.now() };
            })
            .catch(() => {});
        }
        chatLibraryPayload = buildChatLibraryPayload(unifiedLibItems, { metadataOnly: false });
      }
      const userImgMsgIndexes = filteredHistory
        .map((m, i) => (m.role === "user" && typeof m.content === "string" && m.content.includes("data:image/") ? i : -1))
        .filter((i) => i >= 0);
      const keepPayloadImages = new Set(userImgMsgIndexes.slice(-3));
      const payloadMessages = filteredHistory.map((m, i) => ({
        role: m.role,
        content:
          m.role === "user" && typeof m.content === "string" && m.content.includes("data:image/") && !keepPayloadImages.has(i)
            ? m.content.replace(/!\[[^\]]*\]\(data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+\)/g, "[прикреплённое изображение]")
            : m.content,
      }));
      const nowClient = new Date();
      const clientTimezone = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        } catch {
          return "UTC";
        }
      })();
      const requestPayload = JSON.stringify({
        messages: payloadMessages,
        reasoning: thinking && subscriptionState.isPro,
        councilMode: councilMode && subscriptionState.isPro,
        webSearch,
        model,
        agent: !subscriptionState.isPro && (agent === "coder" || agent === "hacker" || agent === "creative") ? "universal" : agent,
        aiStyle: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_style") || "") : "",
        aiCreativity: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_creativity") || "balance") : "balance",
        aiLength: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_length") || "medium") : "medium",
        gmailConnected: !!getCachedGmailToken(),
        clientTimeIso: nowClient.toISOString(),
        clientLocalTime: nowClient.toLocaleString(localeFor(lang), {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
        clientTimezone,
        clientTzOffsetMinutes: nowClient.getTimezoneOffset(),
        userAttachments: sentAttachments.map((a) => {
          const isImg = a.kind === "image" || a.dataUrl.startsWith("data:image/");
          const hasExtractedText =
            typeof a.parsedContent === "string" &&
            a.parsedContent.length >= 80 &&
            !a.parsedContent.startsWith("[Attachment]") &&
            !a.parsedContent.includes("failed to parse") &&
            !a.parsedContent.includes("не содержит встроенного текстового слоя") &&
            !a.parsedContent.includes("Текстовых блоков <a:t> на слайдах не обнаружено");
          const shouldOmitLargeDataUrl = !isImg && hasExtractedText && a.dataUrl.length > 420_000;
          return {
            name: a.name,
            dataUrl: shouldOmitLargeDataUrl ? "" : a.dataUrl,
            type: a.mimeType || (a.dataUrl.startsWith("data:") ? a.dataUrl.slice(5, a.dataUrl.indexOf(";")) : "application/octet-stream"),
          };
        }),
        libraryFiles: chatLibraryPayload,
        ...(cloudMemoriesRef.current.length > 0 ? { clientMemories: cloudMemoriesRef.current } : {}),
        ...(previousGeneratedImage ? { previousGeneratedImage } : {}),
        ...(deviceFp ? { deviceFp } : {}),
        imageQuota: {
          used: imageSnap.usage.image,
          resetAt: imageSnap.resetAt.image,
        },
      });

      const subProof = getStoredSubscriptionProof(user?.id);
      const runStreamAttempt = async () => {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
            ...(deviceFp ? { "x-device-fp": deviceFp } : {}),
          },
          body: requestPayload,
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          let errDetail = `HTTP ${res.status}`;
          try {
            const ct = res.headers.get("content-type") || "";
            if (ct.includes("application/json")) {
              const data = await res.json();
              errDetail = data.error || data.message || errDetail;
            } else {
              const text = await res.text();
              errDetail = text.slice(0, 200) || errDetail;
            }
          } catch {  }
          throw new Error(errDetail);
        }

        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("text/event-stream")) {
          let snippet = "";
          try {
            snippet = (await res.text()).slice(0, 200);
          } catch {  }
          throw new Error(
            contentType.includes("text/html")
              ? "API route /api/chat returned HTML instead of an event stream. Please ensure the backend server is running."
              : `Unexpected response (${contentType || "unknown"}): ${snippet}`
          );
        }
        return res.body;
      };

      let streamBody: ReadableStream<Uint8Array> | null = null;
      let lastNetErr: any = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          streamBody = await runStreamAttempt();
          break;
        } catch (fetchErr: any) {
          lastNetErr = fetchErr;
          if (controller.signal.aborted || fetchErr?.name === "AbortError" || attempt >= 1) {
            throw fetchErr;
          }
          await new Promise((r) => setTimeout(r, 350));
        }
      }
      if (!streamBody) throw lastNetErr || new Error("Failed to fetch");

      const reader = streamBody.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "delta";
      let contentBuf = "";
      let reasoningBuf = "";

      let streamDone = false;
      const CLIENT_STREAM_STALL_MS = 45_000;
      while (!streamDone) {
        let clientStallTimer: ReturnType<typeof setTimeout> | null = null;
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_resolve, reject) => {
            clientStallTimer = setTimeout(() => {
              controller.abort();
              reject(new Error(t("Server response timed out. Please try again.")));
            }, CLIENT_STREAM_STALL_MS);
          }),
        ]).finally(() => {
          if (clientStallTimer) clearTimeout(clientStallTimer);
        });
        if (done) {
          streamDone = true;
          buffer += decoder.decode();
        } else {
          buffer += decoder.decode(value, { stream: true });
        }
        buffer = buffer.replace(/\r\n/g, "\n");
        const parts = buffer.split("\n\n");
        buffer = streamDone ? "" : (parts.pop() ?? "");
        if (streamDone && buffer.trim()) {
          parts.push(buffer);
          buffer = "";
        }
        for (const chunk of parts) {
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              const raw = line.slice(5).trim();
              if (currentEvent === "delta") {
                try {
                  contentBuf += JSON.parse(raw) as string;
                  currentAssistantMsg.content = contentBuf;
                  if (reasoningBuf) currentAssistantMsg.reasoning = reasoningBuf;
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "reasoning") {
                try {
                  reasoningBuf += JSON.parse(raw) as string;
                  currentAssistantMsg.reasoning = reasoningBuf;
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "artifact") {
                try {
                  const art = JSON.parse(raw) as Artifact;
                  currentAssistantMsg.artifacts = [...(currentAssistantMsg.artifacts ?? []), art];
                  updateLiveUi();
                  // Persist immediately so chat artifacts are available in Library even
                  // if the user navigates away before the background sync finishes.
                  const extMapForLibrary: Record<string, string> = {
                    html: "html", css: "css", javascript: "js", js: "js",
                    typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
                    python: "py", py: "py", json: "json", yaml: "yml",
                    yml: "yml", markdown: "md", md: "md", sql: "sql",
                    bash: "sh", sh: "sh", text: "txt", txt: "txt",
                  };
                  const artifactExt = extMapForLibrary[art.language?.toLowerCase()] || "txt";
                  const artifactName = `${(art.title || "artifact").replace(/\.(?:html?|css|js|jsx|ts|tsx|py|json|ya?ml|md|sql|sh|txt)$/i, "")}.${artifactExt}`;
                  upsertFlowLibraryFiles([{
                    name: artifactName,
                    type: "artifact",
                    content: art.content || "",
                    projectId: null,
                    taskTitle: art.title || "Artifact",
                  }]);
                  try {
                    const artFile = new File([art.content], artifactName, { type: "text/plain;charset=utf-8" });
                    void addFileToUnifiedLibrary(artFile, { taskTitle: art.title || "Artifact" }).catch(() => {});
                  } catch {}
                } catch {  }
              } else if (currentEvent === "image_start") {
                try {
                  const start = JSON.parse(raw) as { title?: string; prompt?: string };
                  if (start.title && start.prompt) {
                    currentAssistantMsg.pendingImage = { title: start.title, prompt: start.prompt };
                    updateLiveUi();
                  }
                } catch {  }
              } else if (currentEvent === "image") {
                try {
                  const img = JSON.parse(raw) as GeneratedImage;
                  if (img && typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/")) {
                    currentAssistantMsg.pendingImage = undefined;
                    currentAssistantMsg.images = [...(currentAssistantMsg.images ?? []), img];
                    consumePrompt("image", usageUid);
                    updateLiveUi(true);
                    if (img.dataUrl.length > 200_000) {
                      void compressImageDataUrlIfNeeded(img.dataUrl, 200_000).then((compactUrl) => {
                        if (compactUrl && compactUrl !== img.dataUrl && currentAssistantMsg.images) {
                          currentAssistantMsg.images = currentAssistantMsg.images.map((item) =>
                            item.id === img.id ? { ...item, dataUrl: compactUrl } : item,
                          );
                          updateLiveUi(true);
                        }
                      });
                    }
                  }
                } catch {  }
              } else if (currentEvent === "image_error") {
                currentAssistantMsg.pendingImage = undefined;
                updateLiveUi();
              } else if (currentEvent === "image_fallback_notice") {
                try {
                  const notice = JSON.parse(raw) as {
                    message?: string;
                    retryAfterMinutes?: number;
                    limit?: number;
                  };
                  const noticeText = notice.message
                    ? sanitizeErrorForUser(notice.message)
                    : `IGseek Image limit (${notice.limit ?? 4} images/hr) reached. Using fast IGseek model${
                        notice.retryAfterMinutes ? ` (~${notice.retryAfterMinutes} min)` : ""
                      }.`;
                  currentAssistantMsg.imageFallbackNotice = noticeText;
                  toast.info(noticeText, { duration: 6000 });
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "photo_usage") {
                try {
                  const quota = JSON.parse(raw) as { used?: number; limit?: number; resetAt?: number };
                  if (typeof quota.used === "number" && quota.used >= PROMPT_LIMITS.image) {
                    markScopeExhausted("image", usageUid, quota.resetAt);
                  }
                } catch {  }
              } else if (currentEvent === "image_limit") {
                try {
                  const limitEvt = JSON.parse(raw) as {
                    used?: number;
                    limit?: number;
                    resetAt?: number;
                  };
                  const effectiveReset = markScopeExhausted("image", usageUid, limitEvt.resetAt);
                  currentAssistantMsg.pendingImage = undefined;
                  currentAssistantMsg.limitCooldown = {
                    scope: "image",
                    used: limitEvt.used ?? PROMPT_LIMITS.image,
                    limit: limitEvt.limit ?? PROMPT_LIMITS.image,
                    resetAt: effectiveReset,
                  };
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "web_image") {
                try {
                  const webImgPayload = JSON.parse(raw) as WebImagePayload;
                  currentAssistantMsg.webImages = [...(currentAssistantMsg.webImages ?? []), webImgPayload];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "calendar_event") {
                try {
                  const rawEvt = JSON.parse(raw) as any;
                  const startIso =
                    rawEvt?.start?.dateTime ||
                    rawEvt?.start?.date ||
                    rawEvt?.startTime ||
                    new Date(Date.now() + 3600_000).toISOString();
                  const parsedStart = new Date(startIso);
                  const safeStart = !Number.isNaN(parsedStart.getTime())
                    ? parsedStart.toISOString()
                    : new Date(Date.now() + 3600_000).toISOString();
                  const endRaw = rawEvt?.end?.dateTime || rawEvt?.end?.date || rawEvt?.endTime;
                  const parsedEnd = endRaw ? new Date(endRaw) : new Date(new Date(safeStart).getTime() + 3600_000);
                  const safeEnd = !Number.isNaN(parsedEnd.getTime())
                    ? parsedEnd.toISOString()
                    : new Date(new Date(safeStart).getTime() + 3600_000).toISOString();
                  const remList = Array.isArray(rawEvt?.reminderMinutes)
                    ? rawEvt.reminderMinutes
                    : typeof rawEvt?.reminderMinutes === "number"
                      ? [rawEvt.reminderMinutes]
                      : undefined;
                  const normalizedEvt: CalendarEventPayload & { id?: string; action?: string; eventId?: string; query?: string } = {
                    id: rawEvt?.id,
                    summary: rawEvt?.summary || "Calendar Event",
                    description: rawEvt?.description,
                    location: rawEvt?.location,
                    start: rawEvt?.start?.dateTime || rawEvt?.start?.date ? rawEvt.start : { dateTime: safeStart },
                    end: rawEvt?.end?.dateTime || rawEvt?.end?.date ? rawEvt.end : { dateTime: safeEnd },
                    reminderMinutes: remList,
                    action: rawEvt?.action || "create",
                    eventId: rawEvt?.eventId,
                    query: rawEvt?.query,
                  };
                  currentAssistantMsg.calendarEvents = [...(currentAssistantMsg.calendarEvents ?? []), normalizedEvt];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "task_event") {
                try {
                  const taskEvt = JSON.parse(raw);
                  currentAssistantMsg.taskEvents = [...(currentAssistantMsg.taskEvents ?? []), taskEvt];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "gmail_event") {
                try {
                  const gmailEvt = JSON.parse(raw);
                  currentAssistantMsg.gmailEvents = [...(currentAssistantMsg.gmailEvents ?? []), gmailEvt];
                  updateLiveUi();
                  if (gmailEvt.action === "draft") {
                    saveLocalEmail({
                      to: gmailEvt.to || "",
                      from: t("You (Local)"),
                      subject: gmailEvt.subject || "Draft",
                      body: gmailEvt.body || "",
                      snippet: (gmailEvt.body || "").slice(0, 120),
                      labelIds: ["DRAFT"],
                    });
                  }
                } catch {  }
              } else if (currentEvent === "notification_event") {
                try {
                  const notifEvt = JSON.parse(raw) as PushNotificationPayload;
                  currentAssistantMsg.notifications = [...(currentAssistantMsg.notifications ?? []), notifEvt];
                  updateLiveUi();
                  void triggerOrSchedulePushNotification(notifEvt);
                } catch {  }
              } else if (currentEvent === "refusal_event") {
                try {
                  const refEvt = JSON.parse(raw);
                  currentAssistantMsg.refusals = [...(currentAssistantMsg.refusals ?? []), refEvt];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "tab_transition_event") {
                try {
                  const transEvt = JSON.parse(raw);
                  currentAssistantMsg.tabTransitions = [...(currentAssistantMsg.tabTransitions ?? []), transEvt];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "memory_updated") {
                window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
                setMemoryPulse((n) => n + 1);
                currentAssistantMsg.memorySaved = true;
                updateLiveUi();
              } else if (currentEvent === "error") {
                const hasExistingResult = Boolean(
                  currentAssistantMsg.limitCooldown ||
                  currentAssistantMsg.images?.length ||
                  currentAssistantMsg.artifacts?.length ||
                  currentAssistantMsg.webImages?.length ||
                  currentAssistantMsg.calendarEvents?.length ||
                  currentAssistantMsg.taskEvents?.length ||
                  currentAssistantMsg.gmailEvents?.length ||
                  currentAssistantMsg.notifications?.length ||
                  contentBuf.trim()
                );
                if (!hasExistingResult) {
                  let errMsg = "IGseek AI stream error";
                  try {
                    const parsedErr = JSON.parse(raw);
                    if (typeof parsedErr === "string" && parsedErr.trim()) errMsg = parsedErr.trim();
                  } catch {
                    if (raw) errMsg = raw;
                  }
                  throw new Error(sanitizeErrorForUser(errMsg, "IGseek AI stream error"));
                }
              }
            }
          }
        }
      }
      if (
        !controller.signal.aborted &&
        !contentBuf.trim() &&
        !reasoningBuf.trim() &&
        !currentAssistantMsg.limitCooldown &&
        !currentAssistantMsg.artifacts?.length &&
        !currentAssistantMsg.images?.length &&
        !currentAssistantMsg.webImages?.length &&
        !currentAssistantMsg.calendarEvents?.length &&
        !currentAssistantMsg.taskEvents?.length &&
        !currentAssistantMsg.gmailEvents?.length &&
        !currentAssistantMsg.refusals?.length &&
        !currentAssistantMsg.tabTransitions?.length
      ) {
        currentAssistantMsg.content = "⚠️ " + t("Failed to get a response from the server. Please try again.");
      }
      currentAssistantMsg.pendingImage = undefined;
      updateLiveUi(true);
    } catch (err: any) {
      currentAssistantMsg.pendingImage = undefined;
      if (err?.name !== "AbortError") {
        const hasExistingResult = Boolean(
          currentAssistantMsg.limitCooldown ||
          currentAssistantMsg.content?.trim() ||
          currentAssistantMsg.artifacts?.length ||
          currentAssistantMsg.images?.length ||
          currentAssistantMsg.webImages?.length ||
          currentAssistantMsg.calendarEvents?.length ||
          currentAssistantMsg.taskEvents?.length ||
          currentAssistantMsg.gmailEvents?.length ||
          currentAssistantMsg.refusals?.length ||
          currentAssistantMsg.tabTransitions?.length
        );
        if (!hasExistingResult) {
          const cleanErr = err?.message ? sanitizeErrorForUser(err.message, "") : "";
          const errorDetail = cleanErr ? `: ${cleanErr}` : "";
          if (regenMeta?.previousVariants.length) {
            toast.error(t("Something went wrong. Please try again.") + errorDetail);
          } else {
            currentAssistantMsg.content = currentAssistantMsg.content || ("⚠️ " + t("Something went wrong. Please try again.") + errorDetail);
            updateLiveUi(true);
          }
        }
      }
    } finally {
      if (rafFlushId !== null) {
        cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      currentAssistantMsg.pendingImage = undefined;
      if (activeChatReceiptRef.current === receipt) {
        activeChatReceiptRef.current = null;
      }
      // A newer turn (edit / regenerate) may already own this chat slot — don't clobber it.
      const ownsJobSlot = backgroundJobsRef.current.get(jobKey)?.controller === controller;
      if (ownsJobSlot) backgroundJobsRef.current.delete(jobKey);
      setStreamingMsgIds((prev) => {
        const next = new Set(prev);
        next.delete(assistantMsg.id);
        return next;
      });
      const hasGeneratedOutput = Boolean(
        currentAssistantMsg.content?.trim() ||
        currentAssistantMsg.reasoning?.trim() ||
        currentAssistantMsg.artifacts?.length ||
        currentAssistantMsg.images?.length ||
        currentAssistantMsg.webImages?.length ||
        currentAssistantMsg.calendarEvents?.length ||
        currentAssistantMsg.taskEvents?.length ||
        currentAssistantMsg.gmailEvents?.length ||
        currentAssistantMsg.refusals?.length ||
        currentAssistantMsg.tabTransitions?.length ||
        currentAssistantMsg.limitCooldown
      );
      if (!hasGeneratedOutput && regenMeta?.previousVariants.length) {
        const fallback = regenMeta.previousVariants[regenMeta.previousVariants.length - 1];
        currentAssistantMsg.content = fallback.content;
        currentAssistantMsg.reasoning = fallback.reasoning;
        currentAssistantMsg.artifacts = fallback.artifacts;
        currentAssistantMsg.images = fallback.images;
        currentAssistantMsg.webImages = fallback.webImages;
        currentAssistantMsg.timestamp = fallback.timestamp || currentAssistantMsg.timestamp;
        if (regenMeta.isProVariants) {
          currentAssistantMsg.variants = compactVariantsForStorage(regenMeta.previousVariants);
          currentAssistantMsg.activeVariantIndex = Math.max(0, currentAssistantMsg.variants.length - 1);
        } else {
          currentAssistantMsg.variants = undefined;
          currentAssistantMsg.activeVariantIndex = undefined;
        }
        updateLiveUi(true);
      } else if (regenMeta?.isProVariants && hasGeneratedOutput && !currentAssistantMsg.limitCooldown) {
        const newVariant: ChatMessageVariant = {
          content: currentAssistantMsg.content ?? "",
          reasoning: currentAssistantMsg.reasoning,
          artifacts: currentAssistantMsg.artifacts,
          images: currentAssistantMsg.images,
          webImages: currentAssistantMsg.webImages,
          timestamp: currentAssistantMsg.timestamp || new Date().toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" }),
          createdAt: Date.now(),
        };
        const mergedVariants = compactVariantsForStorage([...(regenMeta.previousVariants ?? []), newVariant]);
        currentAssistantMsg.variants = mergedVariants;
        currentAssistantMsg.activeVariantIndex = Math.max(0, mergedVariants.length - 1);
        updateLiveUi(true);
      } else if (regenMeta && !regenMeta.isProVariants) {
        currentAssistantMsg.variants = undefined;
        currentAssistantMsg.activeVariantIndex = undefined;
        updateLiveUi(true);
      }
      if (chatId) {
        if (ownsJobSlot || !backgroundJobsRef.current.has(chatId)) {
          setGeneratingChatIds((prev) => {
            const next = new Set(prev);
            next.delete(chatId);
            return next;
          });
        }

        const asst = currentAssistantMsg;
        if (user && !deletedChatIdsRef.current.has(chatId) && !discardedMsgIdsRef.current.has(asst.id)) {
          const forGuest = isGuest || user.id === GUEST_ID;
          const nowIso = new Date().toISOString();
          if (forGuest) {
            const store = readGuestStore();
            const list = (store.messages[chatId] ??= []);
            const existingIdx = list.findIndex((m) => m.id === asst.id);
            const msgRecord: GuestStoredMessage = {
              id: asst.id,
              role: "assistant",
              content: asst.content ?? "",
              created_at: nowIso,
              reasoning: asst.reasoning ?? undefined,
              artifacts: asst.artifacts ?? undefined,
              images: asst.images ?? undefined,
              webImages: asst.webImages ?? undefined,
              calendarEvents: asst.calendarEvents ?? undefined,
              taskEvents: asst.taskEvents ?? undefined,
              gmailEvents: asst.gmailEvents ?? undefined,
              refusals: asst.refusals ?? undefined,
              tabTransitions: asst.tabTransitions ?? undefined,
              memorySaved: asst.memorySaved ?? undefined,
              variants: asst.variants ?? undefined,
              activeVariantIndex: typeof asst.activeVariantIndex === "number" ? asst.activeVariantIndex : undefined,
              position: assistantPosition,
            };
            if (existingIdx >= 0) {
              list[existingIdx] = msgRecord;
            } else {
              list.push(msgRecord);
            }
            store.chats = store.chats.map((c) => (c.id === chatId ? { ...c, updated_at: nowIso } : c));
            writeGuestStore(store);
            setChats(store.chats);
          } else {
            savingChatIdRef.current = chatId;
            void (async () => {
              try {
                if (asst.images && asst.images.length > 0) {
                  const compressedImgs = await Promise.all(
                    asst.images.map(async (img) => ({
                      ...img,
                      dataUrl:
                        typeof img.dataUrl === "string" && img.dataUrl.length > 200_000
                          ? await compressImageDataUrlIfNeeded(img.dataUrl, 200_000)
                          : img.dataUrl,
                    })),
                  );
                  asst.images = compressedImgs;
                  if (asst.variants && asst.variants.length > 0) {
                    const lastIdx = asst.variants.length - 1;
                    asst.variants = asst.variants.map((v, i) =>
                      i === lastIdx ? { ...v, images: compressedImgs } : v,
                    );
                  }
                  updateLiveUi(true);
                }
                if (preSavePromise) {
                  await preSavePromise.catch(() => {});
                }
                if (chatEnsureMeta?.title) {
                  await supabase.from("chats").insert({
                    id: chatId,
                    user_id: user.id,
                    title: chatEnsureMeta.title,
                    chat_type: "chat",
                    updated_at: nowIso,
                  });
                }
                if (chatEnsureMeta?.userMsg) {
                  await supabase.from("chat_messages").insert({
                    id: chatEnsureMeta.userMsg.id,
                    chat_id: chatId,
                    user_id: user.id,
                    role: "user",
                    content: chatEnsureMeta.userMsg.content,
                    position: chatEnsureMeta.userPosition ?? Math.max(0, assistantPosition - 1),
                  });
                }
                const { error: saveErr } = await supabase.from("chat_messages").insert({
                  id: asst.id,
                  chat_id: chatId,
                  user_id: user.id,
                  role: "assistant",
                  content: asst.content ?? "",
                  reasoning: asst.reasoning ?? null,
                  artifacts: (asst.artifacts as unknown as Json) ?? null,
                  images: (asst.images as unknown as Json) ?? null,
                  web_images: (asst.webImages as unknown as Json) ?? null,
                  calendar_events: (asst.calendarEvents as unknown as Json) ?? null,
                  task_events: (asst.taskEvents as unknown as Json) ?? null,
                  gmail_events: (asst.gmailEvents as unknown as Json) ?? null,
                  refusals: (asst.refusals as unknown as Json) ?? null,
                  tab_transitions: (asst.tabTransitions as unknown as Json) ?? null,
                  memory_saved: asst.memorySaved ?? null,
                  variants: (asst.variants as unknown as Json) ?? null,
                  active_variant_index: typeof asst.activeVariantIndex === "number" ? asst.activeVariantIndex : null,
                  position: assistantPosition,
                });
                if (saveErr) {
                  console.error("Cloud save assistant message error:", saveErr);
                }
                await supabase.from("chats").update({ updated_at: nowIso }).eq("id", chatId);
                void refreshChats();
              } catch (e) {
                console.error("Cloud save chat error:", e);
              } finally {
                if (savingChatIdRef.current === chatId) {
                  savingChatIdRef.current = null;
                }
                pendingLocalMsgIdsRef.current.delete(asst.id);
                if (chatEnsureMeta?.userMsg) pendingLocalMsgIdsRef.current.delete(chatEnsureMeta.userMsg.id);
              }
            })();
          }
        }
      }
    }
  };

  const sendChat = async (text: string): Promise<boolean> => {
    if (chatVoice.isRecording) chatVoice.stop();
    const trimmed = text.trim();
    if (attachments.some((a) => a.parsing)) return false;
    if ((!trimmed && !attachments.length) || isSending) return false;
    if (isLocked) { setProfileOpen(true); return false; }

    const currentAttachments = [...attachments];
    const imageMd = currentAttachments
      .filter((a) => a.kind === "image")
      .map((a) => `![${a.name}](${a.dataUrl})`)
      .join("\n");
    const fileMd = currentAttachments
      .filter((a) => a.kind === "file")
      .map((a) => {
        const meta = encodeURIComponent(JSON.stringify({ name: a.name, size: a.sizeLabel, mimeType: a.mimeType }));
        const body = a.parsedContent || `[Attachment] **${a.name}** (${a.sizeLabel})`;
        return `<!--IGFILE:${meta}-->\n${body}\n<!--/IGFILE-->`;
      })
      .join("\n");
    const full = [imageMd, fileMd, trimmed].filter(Boolean).join("\n\n");

    const currentTime = new Date().toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" });
    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: "user", content: full, timestamp: currentTime };
    const receipt: PromptReceipt | null = null;
    activeChatReceiptRef.current = null;

    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      reasoning: thinking ? "" : undefined,
      timestamp: currentTime,
    };
    const nextMessages = [...messages, userMsg];
    let chatId = activeChatId;
    const isNewChat = !chatId && Boolean(user);
    if (isNewChat) {
      chatId = crypto.randomUUID();
      setActiveChatId(chatId);
      activeChatIdRef.current = chatId;
      savingChatIdRef.current = chatId;
    }

    // Mark message & chat as actively streaming synchronously BEFORE rendering the empty assistant bubble.
    // Refs are updated right away too: the local-DB write of the user message below fires the storage
    // subscription synchronously, before React re-renders and refreshes these refs.
    pendingLocalMsgIdsRef.current.add(userMsg.id);
    pendingLocalMsgIdsRef.current.add(assistantMsg.id);
    streamingMsgIdsRef.current = new Set(streamingMsgIdsRef.current).add(assistantMsg.id);
    if (chatId) generatingChatIdsRef.current = new Set(generatingChatIdsRef.current).add(chatId);
    setStreamingMsgIds((prev) => new Set(prev).add(assistantMsg.id));
    if (chatId) {
      setGeneratingChatIds((prev) => new Set(prev).add(chatId!));
    }
    setMessages([...nextMessages, assistantMsg]);
    setInput("");
    setAttachments([]);
    stickToBottomRef.current = true;
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 40);

    const positionBase = messages.length;
    const nowIso = new Date().toISOString();
    let chatEnsureMeta: { title: string; userMsg?: ChatMessage; userPosition?: number } | undefined;
    let preSavePromise: Promise<void> | undefined;
    if (user && isGuest && chatId) {
      const store = readGuestStore();
      if (isNewChat) {
        store.chats.unshift({
          id: chatId,
          title: chatTitleFrom(full),
          updated_at: nowIso,
          is_saved: false,
          project_id: null,
        });
        store.messages[chatId] = [];
      }
      const list = (store.messages[chatId] ??= []);
      if (!list.some((m) => m.id === userMsg.id)) {
        list.push({
          id: userMsg.id,
          role: "user",
          content: userMsg.content,
          created_at: nowIso,
          position: positionBase,
        });
      }
      store.chats = [
        { ...(store.chats.find((c) => c.id === chatId) ?? { id: chatId, title: chatTitleFrom(full), is_saved: false, project_id: null }), updated_at: nowIso },
        ...store.chats.filter((c) => c.id !== chatId),
      ];
      writeGuestStore(store);
      setChats(store.chats);
    } else if (user && chatId) {
      const title = chatTitleFrom(full);
      const targetChatId = chatId;
      const targetUserId = user.id;
      if (isNewChat) {
        setChats((prev) => [{ id: targetChatId, title, updated_at: nowIso, is_saved: false, project_id: null }, ...prev]);
      }
      // Fire Firestore persistence concurrently in background so /api/chat starts in <5ms!
      const ensureState: { title: string; userMsg?: ChatMessage; userPosition?: number } = { title };
      chatEnsureMeta = ensureState;
      preSavePromise = (async () => {
        if (isNewChat) {
          const { error: createErr } = await supabase
            .from("chats")
            .insert({ id: targetChatId, user_id: targetUserId, title, chat_type: "chat", updated_at: nowIso });
          if (createErr) {
            console.error("Initial cloud chat create failed (will retry on assistant save):", createErr);
            ensureState.userMsg = userMsg;
            ensureState.userPosition = positionBase;
          } else {
            ensureState.title = "";
          }
        } else {
          ensureState.title = "";
        }
        const { error: userMsgErr } = await supabase.from("chat_messages").insert({
          id: userMsg.id,
          chat_id: targetChatId,
          user_id: targetUserId,
          role: "user",
          content: userMsg.content,
          position: positionBase,
        });
        if (userMsgErr) {
          console.error("Cloud user message insert failed (will retry on assistant save):", userMsgErr);
          ensureState.userMsg = userMsg;
          ensureState.userPosition = positionBase;
        }
      })().catch((e) => {
        console.error("Background cloud pre-save error:", e);
        ensureState.userMsg = userMsg;
        ensureState.userPosition = positionBase;
      });
    }

    await runAssistantTurn(nextMessages, chatId, assistantMsg, positionBase + 1, currentAttachments, receipt, chatEnsureMeta, preSavePromise);
    return true;
  };
  sendChatRef.current = sendChat;

  const editMessage = async (msgId: string, newText: string) => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0 || messages[idx].role !== "user") return;

    const editedUser: ChatMessage = { ...messages[idx], content: trimmed };
    const baseMessages = [...messages.slice(0, idx), editedUser];
    const keptIds = new Set(baseMessages.map((m) => m.id));
    const removedIds = messages.slice(idx + 1).map((m) => m.id);
    const receipt: PromptReceipt | null = null;
    activeChatReceiptRef.current = null;

    if (activeChatId) {
      const job = backgroundJobsRef.current.get(activeChatId);
      if (job) {
        job.controller.abort();
        backgroundJobsRef.current.delete(activeChatId);
        setStreamingMsgIds((prev) => {
          const next = new Set(prev);
          next.delete(job.assistantMsg.id);
          return next;
        });
        setGeneratingChatIds((prev) => {
          const next = new Set(prev);
          next.delete(activeChatId);
          return next;
        });
      }
    }
    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      reasoning: thinking ? "" : undefined,
      timestamp: new Date().toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" }),
    };
    pendingLocalMsgIdsRef.current.add(assistantMsg.id);
    for (const id of removedIds) {
      pendingLocalMsgIdsRef.current.delete(id);
      discardedMsgIdsRef.current.add(id);
    }
    streamingMsgIdsRef.current = new Set(streamingMsgIdsRef.current).add(assistantMsg.id);
    if (activeChatId) generatingChatIdsRef.current = new Set(generatingChatIdsRef.current).add(activeChatId);
    setStreamingMsgIds((prev) => new Set(prev).add(assistantMsg.id));
    if (activeChatId) {
      setGeneratingChatIds((prev) => new Set(prev).add(activeChatId));
    }
    setMessages([...baseMessages, assistantMsg]);

    let editPreSavePromise: Promise<void> | undefined;
    if (user && activeChatId) {
      if (isGuest) {
        const store = readGuestStore();
        const filtered = (store.messages[activeChatId] ?? [])
          .filter((m) => keptIds.has(m.id))
          .map((m, i) => (m.id === msgId ? { ...m, content: trimmed, position: i } : { ...m, position: i }));
        store.messages[activeChatId] = filtered;
        writeGuestStore(store);
      } else {
        editPreSavePromise = (async () => {
          // 1. Drop everything that came after the edited message (local cache, Firestore and the
          //    /api/sync backup), so the conversation is "rewound" instead of new replies piling up.
          if (removedIds.length > 0) {
            await supabase.from("chat_messages").delete().in("id", removedIds);
          }
          // 2. Normalise positions of the kept messages: stored positions may have gaps (other
          //    devices, deletions) and the new reply is saved at `idx + 1`.
          await supabase.from("chat_messages").update({ content: trimmed, position: idx }).eq("id", msgId);
          await Promise.all(
            baseMessages.slice(0, idx).map((m, i) =>
              supabase.from("chat_messages").update({ position: i }).eq("id", m.id).then(() => undefined, () => undefined),
            ),
          );
        })().catch((e) => console.error("Background edit sync error:", e));
      }
    }
    await runAssistantTurn(baseMessages, activeChatId, assistantMsg, idx + 1, [], receipt, undefined, editPreSavePromise);
  };

  const regenerateMessage = async (msgId: string) => {
    if (!isAuthed) { setAuthOpen(true); return; }
    if (isLocked) { setProfileOpen(true); return; }
    if (isSending) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0 || messages[idx].role !== "assistant") return;

    const target = messages[idx];
    // Reply history ("swipes") is always preserved. Previously it was wiped whenever the Pro status
    // was not (yet) resolved, which made swipes disappear over time. Browsing old variants is still
    // gated in selectMessageVariant.
    const isProNow = true;
    let previousVariants: ChatMessageVariant[] = [];
    if (isProNow) {
      if (target.variants && target.variants.length > 0) {
        previousVariants = [...target.variants];
      } else if (
        target.content?.trim() ||
        target.reasoning?.trim() ||
        target.artifacts?.length ||
        target.images?.length ||
        target.webImages?.length
      ) {
        previousVariants = [
          {
            content: target.content ?? "",
            reasoning: target.reasoning,
            artifacts: target.artifacts,
            images: target.images,
            webImages: target.webImages,
            timestamp: target.timestamp,
            createdAt: Date.now(),
          },
        ];
      }
    }

    const baseMessages = messages.slice(0, idx);
    const currentTime = new Date().toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" });
    const freshAssistantMsg: ChatMessage = {
      id: target.id,
      role: "assistant",
      content: "",
      reasoning: thinking ? "" : undefined,
      timestamp: currentTime,
      variants: isProNow ? previousVariants : undefined,
      activeVariantIndex: isProNow ? previousVariants.length : undefined,
    };

    setStreamingMsgIds((prev) => new Set(prev).add(freshAssistantMsg.id));
    if (activeChatId) {
      setGeneratingChatIds((prev) => new Set(prev).add(activeChatId));
    }
    setMessages((prev) => prev.map((m) => (m.id === target.id ? freshAssistantMsg : m)));

    await runAssistantTurn(
      baseMessages,
      activeChatId,
      freshAssistantMsg,
      idx,
      [],
      null,
      undefined,
      undefined,
      { previousVariants, isProVariants: isProNow },
    );
  };

  const selectMessageVariant = async (msgId: string, variantIdx: number) => {
    if (!subscriptionState.isPro) {
      toast.info(lang === "ru" ? "Возврат к прошлым вариантам при зажатии доступен в IGseek Pro" : "Long-press reply history is available in IGseek Pro");
      openProfileTab("subscription");
      return;
    }
    const target = messages.find((m) => m.id === msgId);
    if (!target || target.role !== "assistant" || !target.variants?.length) return;
    if (variantIdx < 0 || variantIdx >= target.variants.length) return;
    const chosen = target.variants[variantIdx];

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              content: chosen.content ?? "",
              reasoning: chosen.reasoning,
              artifacts: chosen.artifacts,
              images: chosen.images,
              webImages: chosen.webImages,
              timestamp: chosen.timestamp || m.timestamp,
              activeVariantIndex: variantIdx,
            }
          : m,
      ),
    );

    if (user && activeChatId) {
      if (isGuest || user.id === GUEST_ID) {
        const store = readGuestStore();
        const list = store.messages[activeChatId] ?? [];
        store.messages[activeChatId] = list.map((m) =>
          m.id === msgId
            ? {
                ...m,
                content: chosen.content ?? "",
                reasoning: chosen.reasoning ?? undefined,
                artifacts: chosen.artifacts ?? undefined,
                images: chosen.images ?? undefined,
                webImages: chosen.webImages ?? undefined,
                activeVariantIndex: variantIdx,
              }
            : m,
        );
        writeGuestStore(store);
      } else {
        await supabase
          .from("chat_messages")
          .update({
            content: chosen.content ?? "",
            reasoning: chosen.reasoning ?? null,
            artifacts: (chosen.artifacts as unknown as Json) ?? null,
            images: (chosen.images as unknown as Json) ?? null,
            web_images: (chosen.webImages as unknown as Json) ?? null,
            active_variant_index: variantIdx,
          })
          .eq("id", msgId);
      }
    }
    toast.success(lang === "ru" ? `Выбран вариант #${variantIdx + 1}` : `Selected version #${variantIdx + 1}`);
  };

  const deleteMessage = async (msgId: string) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const target = messages[idx];
    const ids: string[] = [target.id];
    if (target.role === "user" && messages[idx + 1]?.role === "assistant") {
      ids.push(messages[idx + 1].id);
    } else if (target.role === "assistant" && messages[idx - 1]?.role === "user") {
      ids.unshift(messages[idx - 1].id);
    }

    if (activeChatId) {
      const job = backgroundJobsRef.current.get(activeChatId);
      if (job && ids.includes(job.assistantMsg.id)) {
        job.controller.abort();
        backgroundJobsRef.current.delete(activeChatId);
        setGeneratingChatIds((prev) => {
          const next = new Set(prev);
          next.delete(activeChatId);
          return next;
        });
      }
    }

    for (const id of ids) {
      pendingLocalMsgIdsRef.current.delete(id);
      discardedMsgIdsRef.current.add(id);
    }
    const nextMessages = messages.filter((m) => !ids.includes(m.id));
    setMessages(nextMessages);
    if (user && activeChatId) {
      if (isGuest) {
        const store = readGuestStore();
        store.messages[activeChatId] = (store.messages[activeChatId] ?? [])
          .filter((m) => !ids.includes(m.id))
          .map((m, i) => ({ ...m, position: i }));
        writeGuestStore(store);
      } else {
        await supabase.from("chat_messages").delete().in("id", ids);
        nextMessages.forEach((m, i) => {
          void supabase.from("chat_messages").update({ position: i }).eq("id", m.id);
        });
      }
    }
  };

  const updateMessageText = async (msgId: string, newText: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, content: newText } : m)),
    );
    if (user && activeChatId) {
      if (isGuest || user.id === GUEST_ID) {
        const store = readGuestStore();
        const list = store.messages[activeChatId] ?? [];
        store.messages[activeChatId] = list.map((m) =>
          m.id === msgId ? { ...m, content: newText } : m,
        );
        writeGuestStore(store);
      } else {
        await supabase.from("chat_messages").update({ content: newText }).eq("id", msgId);
      }
    }
    toast.success(t("Message text updated"));
  };

  if (!hydrated || !authReady) {
    return (
      <TContext.Provider value={t}>
        <div className="flex min-h-screen w-full items-center justify-center bg-background text-foreground">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            <span className="text-xs text-muted-foreground uppercase tracking-widest">IGseek</span>
          </div>
        </div>
      </TContext.Provider>
    );
  }

  if (!user) {
    return (
      <TContext.Provider value={t}>
        <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-background px-4 py-8 text-foreground">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage:
                "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
              backgroundSize: "48px 48px",
            }}
          />
          <AuthCard
            onSuccess={() => syncSessionNow()}
          />
        </div>
      </TContext.Provider>
    );
  }

  return (
    <TContext.Provider value={t}>
    <div
      className="flex h-full h-[100dvh] w-full overflow-hidden bg-background text-foreground fixed inset-0"
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length) {
          e.preventDefault();
          void attachFiles(files);
        }
      }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length) {
          e.preventDefault();
          void attachFiles(files);
        }
      }}
    >
      {mobileNavOpen && (
        <div
          className="apk-nav-scrim fixed inset-0 z-40 bg-background/70 backdrop-blur-sm md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        className={`igseek-sidebar ${mobileNavOpen ? "fixed inset-y-0 left-0 z-50 flex" : "hidden"} md:relative md:z-auto md:flex h-full max-h-screen w-[280px] shrink-0 flex-col overflow-hidden bg-white dark:bg-surface backdrop-blur-sm transition-[width] duration-300 ease-out ${
          sidebarOpen ? "md:w-[260px] border-r border-zinc-200 dark:border-border" : "md:w-0 md:border-r-0"
        }`}
      >
        <div className="ig-side-brand flex w-[280px] md:w-[260px] shrink-0 items-center justify-between px-4">
          <div className="flex items-center gap-2.5 select-none">
            <span
              role="img"
              aria-label="IGseek"
              className="logo-mark h-7 w-7 shrink-0"
              style={{ WebkitMaskImage: `url(${logoAsset})`, maskImage: `url(${logoAsset})` }}
            />
            <div className="text-[17px] font-bold tracking-tight select-none">
              <span className="text-black dark:text-[var(--brand)] font-extrabold">IG</span>
              <span className="text-zinc-900 dark:text-white">seek</span>
            </div>
          </div>
          <button
            onClick={() => {
              if (mobileNavOpen) setMobileNavOpen(false);
              else setSidebarOpen(false);
            }}
            className="ig-icon-btn flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
            title={t("Close sidebar")}
            aria-label={t("Close sidebar")}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 w-[280px] md:w-[260px] overflow-y-auto overscroll-contain px-3 pb-3 pt-1">
          <div className="flex flex-col gap-2 w-full">
            <button
              type="button"
              onClick={() => { newChat(); setTab("chat"); setMobileNavOpen(false); }}
              className="ig-new-chat apk-drawer-new-chat flex h-10 w-full items-center gap-2.5 rounded-xl bg-zinc-900 px-3.5 text-[13px] font-semibold text-white shadow-sm transition-all hover:bg-zinc-800 active:scale-[0.99] dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer"
            >
              <SquarePen className="h-4 w-4 shrink-0" />
              <span className="flex-1 text-left">{t("New chat")}</span>
            </button>

            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
              <input
                placeholder={t("Search chats")}
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                onFocus={(e) => { if (!isAuthed) { e.target.blur(); setAuthOpen(true); } }}
                className="ig-side-search h-9 w-full rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-100/70 dark:bg-white/[0.03] pl-9 pr-3 text-[13px] text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-[var(--brand-border)] transition-colors"
              />
            </div>

            <nav className="fx-assemble mt-1 flex flex-col gap-0.5 w-full">
              {[...navPrimary]
                .sort((a, b) => apkRuntime
                  ? ["chat", "flow", "library", "engine", "saved", "wave", "local", "docs"].indexOf(a.id) -
                    ["chat", "flow", "library", "engine", "saved", "wave", "local", "docs"].indexOf(b.id)
                  : 0)
                .map(({ id, icon: Icon, label }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    onClick={() => { setTab(id); setMobileNavOpen(false); }}
                    data-active={active ? "true" : undefined}
                    className={`ig-nav-item relative w-full h-9 rounded-lg px-2.5 flex items-center gap-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "text-zinc-950 dark:text-white"
                        : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.05]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="ig-nav-active"
                        className="ig-nav-indicator bg-zinc-200/70 dark:bg-white/[0.09]"
                        transition={{ type: "spring", stiffness: 420, damping: 36 }}
                      />
                    )}
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-zinc-950 dark:text-white" : "text-zinc-500 dark:text-zinc-400"}`} strokeWidth={active ? 2 : 1.75} />
                    <span className="text-left whitespace-nowrap">{t(label)}</span>
                  </button>
                );
              })}
              <button
                onClick={() => { requireAuth(() => setMemoryOpen(true)); setMemoryPulse(0); }}
                className="ig-nav-item w-full h-9 rounded-lg px-2.5 flex items-center gap-2.5 text-[13px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                title={t("Memory")}
              >
                <NotebookText className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
                <span className="whitespace-nowrap">{t("Memory")}</span>
                {memoryPulse > 0 && (
                  <span className="ml-auto text-[11px] font-mono font-semibold text-zinc-900 dark:text-[var(--brand)] tabular-nums">
                    +{memoryPulse}
                  </span>
                )}
              </button>
            </nav>

            {apkRuntime && projects.length > 0 && (
              <div className="apk-drawer-folders mt-3 mb-2 w-full">
                <div className="px-3 pb-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{t("Folders")}</div>
                <div className="flex w-full gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setActiveDrawerProjectId(null)}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                      activeDrawerProjectId === null
                        ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand)]"
                        : "border-zinc-200/80 bg-zinc-100/70 text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400"
                    }`}
                  >
                    {t("All")}
                  </button>
                  {projects.map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => setActiveDrawerProjectId(project.id)}
                      className={`max-w-[132px] shrink-0 truncate rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                        activeDrawerProjectId === project.id
                          ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand)]"
                          : "border-zinc-200/80 bg-zinc-100/70 text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400"
                      }`}
                    >
                      {project.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="my-2 border-t border-zinc-200/80 dark:border-white/[0.08] w-full" />

            <div className="w-full">
              <div className="flex items-center justify-between px-3 pb-1.5 text-[11px] uppercase tracking-wider text-zinc-500 font-medium select-none">
                <span>{t("Recent")}</span>
                {isAuthed && filteredChats.length > 0 && (
                  <span className="font-mono text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                    {filteredChats.length}
                  </span>
                )}
              </div>
              {isAuthed && filteredChats.length > 0 ? (
                <div className="flex flex-col gap-0.5 w-full">
                  {filteredChats.map((c) => {
                    const isEngine = engineChatIds.has(c.id);
                    const active = (tab === "engine" && c.id === activeEngineChatId) || (tab !== "engine" && c.id === activeChatId);
                    const isEditing = editingChatId === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`group relative flex h-9 w-full items-center gap-2 rounded-xl px-2.5 text-xs transition-colors ${
                          active
                            ? "bg-zinc-200/75 text-zinc-900 font-medium dark:bg-white/[0.08] dark:text-white"
                            : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100/90 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        {isEngine ? (
                          <Cpu className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[var(--brand)]" : "text-zinc-500 dark:text-zinc-400"}`} />
                        ) : (
                          <MessageSquare className={`h-3.5 w-3.5 shrink-0 ${active ? "text-zinc-900 dark:text-[var(--brand)]" : "opacity-55"}`} />
                        )}
                        {isEditing ? (
                          <input
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onBlur={() => { void renameChat(c.id, editingTitle); setEditingChatId(null); }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { void renameChat(c.id, editingTitle); setEditingChatId(null); }
                              if (e.key === "Escape") setEditingChatId(null);
                            }}
                            className="flex-1 min-w-0 bg-transparent text-xs text-zinc-900 dark:text-white outline-none border-b border-zinc-900 dark:border-[var(--brand-border)]"
                          />
                        ) : (
                          <button
                            onClick={() => {
                              if (isEngine) {
                                setActiveEngineChatId(c.id);
                                setTab("engine");
                                setMobileNavOpen(false);
                              } else {
                                void loadChat(c.id);
                                setMobileNavOpen(false);
                              }
                            }}
                            className="flex-1 min-w-0 truncate text-left text-xs flex items-center gap-1.5 cursor-pointer"
                            title={c.title}
                          >
                            <span className="truncate">{c.title || t("New chat")}</span>
                            {isEngine && (
                              <span className="shrink-0 text-[10px] font-medium text-zinc-500 dark:text-[var(--brand)]/85">
                                · Engine
                              </span>
                            )}
                            {(generatingChatIds.has(c.id) || engineGeneratingChatIds.has(c.id)) && (
                              <span className="shrink-0 flex items-center ml-auto text-[var(--brand)]" title={t("AI is generating a response…")}>
                                <Loader2 className="h-3 w-3 animate-spin text-[var(--brand)]" />
                              </span>
                            )}
                          </button>
                        )}
                        {!isEditing && (
                          <div className="flex items-center gap-0.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setEditingChatId(c.id); setEditingTitle(c.title); }}
                              className="flex min-h-[30px] min-w-[30px] sm:min-h-[26px] sm:min-w-[26px] items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200/70 dark:text-zinc-500 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer"
                              title={t("Rename")}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmConfig({
                                  title: t("Delete chat"),
                                  itemLabel: c.title || t("New chat"),
                                  description: t("Chat and all messages will be deleted from this device and IGseek cloud."),
                                  confirmLabel: t("Delete"),
                                  cancelLabel: t("Cancel"),
                                  variant: "danger",
                                  onConfirm: () => deleteChat(c.id),
                                });
                              }}
                              className="flex min-h-[30px] min-w-[30px] sm:min-h-[26px] sm:min-w-[26px] items-center justify-center rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-500/10 dark:text-zinc-500 dark:hover:text-red-400 transition-colors cursor-pointer"
                              title={t("Delete")}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {chatsLoading && (
                    <div className="flex items-center justify-center py-2 text-zinc-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-3 py-4 text-center">
                  <div className="igseek-empty-state px-3 py-3 text-[12px] text-zinc-500">{chatSearch.trim() ? t("No matching chats") : t("No chats yet")}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="ig-side-footer shrink-0 border-t border-zinc-200/80 dark:border-white/[0.08] p-3 space-y-2">
            <button type="button" onClick={() => { setMobileNavOpen(false); if (!user || isGuest) setAuthOpen(true); else setAssistantOpen(true); }}
              className="flex h-9 w-full items-center gap-2 rounded-xl border border-zinc-200/70 px-3 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.05]"
              aria-label="Открыть помощника Pro">
              <Sparkles className="h-3.5 w-3.5 text-[var(--brand)]" />Помощник Pro
            </button>
          <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (isAuthed) {
                openProfileTab("subscription");
              } else {
                setAuthOpen(true);
              }
            }}
            className="min-w-0 flex-1 rounded-xl border border-zinc-200/70 dark:border-white/[0.08] bg-zinc-50/70 hover:bg-zinc-100/90 dark:bg-white/[0.02] dark:hover:bg-white/[0.05] px-2.5 h-9 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Crown className={`h-3.5 w-3.5 shrink-0 ${subscriptionState.isPro ? "text-[var(--brand)]" : "text-zinc-500 dark:text-zinc-400"}`} />
              <span className="text-[12px] font-medium text-zinc-700 dark:text-zinc-300 truncate">
                {subscriptionState.isPro ? "IGseek Pro" : t("Upgrade to Pro")}
              </span>
            </span>
            {subscriptionState.isPro && (
              <span className="shrink-0 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                {`${subscriptionState.daysLeft} ${t("d. left")}`}
              </span>
            )}
          </button>
          <div className="relative shrink-0">
            <button
              onClick={() => setLangOpen((v) => !v)}
              onBlur={() => setTimeout(() => setLangOpen(false), 120)}
              className="ig-icon-btn flex h-9 min-w-9 items-center justify-center gap-0.5 rounded-xl border border-zinc-200/70 dark:border-white/[0.08] px-2 text-[11px] font-semibold uppercase text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:text-white dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              title={t("Language")}
              aria-label={t("Change language")}
            >
              <span>{lang}</span>
            </button>
            <AnimatePresence>
              {langOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-full right-0 z-50 mb-1.5 max-h-72 w-48 overflow-y-auto rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141416] p-1 shadow-2xl text-zinc-900 dark:text-white"
                >
                  {LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setLang(l.code);
                        setLangOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs rounded-xl transition-colors ${
                        lang === l.code ? "text-black dark:text-[var(--brand)] font-semibold bg-zinc-100 dark:bg-[var(--brand-soft)]" : "text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100 dark:text-white dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      <span className="text-sm leading-none">{l.flag}</span>
                      <span className="flex-1 truncate">{l.native}</span>
                      {lang === l.code && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <button
            onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            className="ig-icon-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/70 dark:border-white/[0.08] text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:text-white dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            title={theme === "dark" ? t("Switch to light") : t("Switch to dark")}
            aria-label={t("Toggle theme")}
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          </div>

          {isAuthed ? (
            <button
              onClick={() => openProfileTab("settings")}
              className="w-full rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-100/70 hover:bg-zinc-200/70 dark:bg-white/[0.03] dark:hover:bg-white/[0.06] p-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
            >
              <div className="relative h-8 w-8 shrink-0 rounded-lg bg-zinc-900 dark:bg-[var(--brand)] flex items-center justify-center text-xs font-bold text-white">
                {(user!.name || user!.email || "User").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold text-zinc-900 dark:text-white truncate leading-tight">
                  {user!.name || user!.email?.split("@")[0] || "User"}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate leading-tight mt-0.5">
                  {user!.email || ""}
                </div>
              </div>
              <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500 -rotate-90" />
            </button>
          ) : (
            <button
              onClick={() => setAuthOpen(true)}
              className="w-full rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-[var(--brand)] dark:hover:brightness-110 text-white py-2.5 px-3 text-xs font-semibold transition-colors cursor-pointer"
            >
              {t("Sign in")}
            </button>
          )}
        </div>
      </aside>

      <main className="igseek-workspace-main relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {!apkRuntime && <FogSweep trigger={tab} />}
        {tab !== "chat" && (
          <div
            className="apk-native-canvas pointer-events-none absolute inset-0 opacity-[0.035]"
            style={{
              backgroundImage:
                "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
              backgroundSize: "48px 48px",
            }}
          />
        )}

        {tab !== "flow" && (
          <header
            className={`apk-appbar ig-topbar shrink-0 relative z-40 flex items-center justify-between gap-3 px-3 md:px-5 transition-colors ${
              tab === "chat" && messages.length === 0 ? "ig-topbar--bare" : ""
            }`}
          >
            <div className="apk-appbar-leading flex min-w-0 flex-1 items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) setMobileNavOpen(true);
                  else setSidebarOpen((v) => !v);
                }}
                aria-label={t("Toggle sidebar")}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white/90 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white transition-colors cursor-pointer ${sidebarOpen ? "md:hidden" : ""}`}
              >
                <Menu className="h-4 w-4" />
              </button>
              {!apkRuntime && tab === "chat" && messages.length > 0 ? (
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
                    {activeChatTitle || t("New chat")}
                  </div>
                </div>
              ) : !apkRuntime && tab !== "chat" ? (
                (() => {
                  const current = navPrimary.find((n) => n.id === tab);
                  const CurrentIcon = current?.icon ?? MessageSquare;
                  return (
                    <div key={tab} className="ig-topbar-title flex min-w-0 flex-1 items-center gap-2">
                      <CurrentIcon className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
                      <span className="truncate text-[14px] font-medium tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
                        {tab === "wave" ? "IGseek Wave" : t(current?.label ?? "Chat")}
                      </span>
                    </div>
                  );
                })()
              ) : apkRuntime && tab !== "chat" ? (
                <div className="apk-appbar-section-title min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    {tab === "wave" ? "IGseek Wave" : t(tab === "local" ? "Local" : tab === "library" ? "Library" : tab === "saved" ? "Saved" : tab === "engine" ? "Engine" : tab === "docs" ? "Docs" : "Flow")}
                  </div>
                  {tab === "wave" && (
                    <div className="mt-0.5 truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                      {lang === "ru" ? "Голосовые ходы · без полного дуплекса" : "Voice turns · not full-duplex"}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {apkRuntime && tab === "chat" && (
              <button
                type="button"
                onClick={() => setModelSheetOpen(true)}
                title={t("Choose the base language model for chatting and generation")}
                aria-label={t("Choose model")}
                className="apk-model-selector inline-flex min-w-0 max-w-[54%] shrink items-center justify-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-white/10 bg-white/90 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="logo-mark apk-model-mark h-4 w-4 shrink-0"
                  style={{ WebkitMaskImage: `url(${logoAsset})`, maskImage: `url(${logoAsset})` }}
                />
                <span className="truncate">
                  {MODELS.find((m) => m.id === model)?.name || "IGseek Instinct"}
                </span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    subscriptionState.isPro
                      ? "bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)]"
                      : "bg-zinc-200/70 text-zinc-700 dark:bg-white/10 dark:text-zinc-300"
                  }`}
                >
                  {subscriptionState.isPro ? "Pro" : "Free"}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              </button>
            )}

            {tab === "chat" && (
              <div className="apk-appbar-actions flex shrink-0 items-center gap-1">
                {!apkRuntime && (
                  <button
                    type="button"
                    onClick={() => openProfileTab("settings")}
                    title={t("Choose the base language model for chatting and generation")}
                    className="ig-bar-pill inline-flex min-w-0 max-w-[210px] items-center gap-1.5 rounded-full border border-zinc-200/80 dark:border-white/10 bg-white/90 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <span className="truncate">
                      {MODELS.find((m) => m.id === model)?.name || "IGseek Instinct"}
                    </span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        subscriptionState.isPro
                          ? "bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)]"
                          : "bg-zinc-200/70 text-zinc-700 dark:bg-white/10 dark:text-zinc-300"
                      }`}
                    >
                      {subscriptionState.isPro ? "Pro" : "Free"}
                    </span>
                  </button>
                )}
                {messages.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (!subscriptionState.isPro) {
                          toast.info(
                            lang === "ru"
                              ? "Экспорт чата в Markdown (.md) доступен в IGseek Pro"
                              : "1-click Markdown (.md) chat export is an IGseek Pro feature",
                          );
                          openProfileTab("subscription");
                          return;
                        }
                        const title = activeChatTitle || "IGseek Chat";
                        const mdLines = [
                          `# ${title}`,
                          `_Exported from IGseek · ${new Date().toLocaleString(localeFor(lang))}_`,
                          "",
                          ...messages.flatMap((m) => [
                            `## ${m.role === "user" ? (lang === "ru" ? "Пользователь" : "User") : "IGseek"}`,
                            m.content || "",
                            "",
                          ]),
                        ];
                        const blob = new Blob([mdLines.join("\n")], { type: "text/markdown;charset=utf-8" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "igseek-chat"}.md`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                        toast.success(lang === "ru" ? "Чат экспортирован в .md" : "Chat exported to .md");
                      }}
                      title={
                        subscriptionState.isPro
                          ? lang === "ru"
                            ? "Экспорт чата в .md"
                            : "Export chat (.md)"
                          : lang === "ru"
                            ? "Экспорт в .md (Pro)"
                            : "Export to .md (Pro)"
                      }
                      aria-label={lang === "ru" ? "Экспорт чата в Markdown" : "Export chat to Markdown"}
                      className="ig-bar-btn relative flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white/90 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      {!subscriptionState.isPro && (
                        <span className="ig-pro-chip">
                          PRO
                        </span>
                      )}
                    </button>
                    {apkRuntime && (
                      <button
                        type="button"
                        onClick={() => {
                          if (activeChatId) void toggleSaveChat(activeChatId, !Boolean(chats.find((chat) => chat.id === activeChatId)?.is_saved));
                        }}
                        disabled={!activeChatId}
                        aria-pressed={Boolean(chats.find((chat) => chat.id === activeChatId)?.is_saved)}
                        title={Boolean(chats.find((chat) => chat.id === activeChatId)?.is_saved) ? t("Unsave chat") : t("Save chat")}
                        aria-label={Boolean(chats.find((chat) => chat.id === activeChatId)?.is_saved) ? t("Unsave chat") : t("Save chat")}
                        className={`apk-appbar-action flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white/90 dark:bg-white/[0.04] transition-colors cursor-pointer disabled:opacity-40 ${
                          Boolean(chats.find((chat) => chat.id === activeChatId)?.is_saved)
                            ? "text-[var(--brand)] border-[var(--brand-border)] bg-[var(--brand-soft)]"
                            : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                        }`}
                      >
                        <Bookmark className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={newChat}
                      title={t("New chat")}
                      aria-label={t("New chat")}
                      className="apk-appbar-action flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white/90 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <SquarePen className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            )}
          </header>
        )}

        <div
          ref={scrollContainerRef}
          className={`relative z-10 flex-1 min-h-0 scroll-smooth overscroll-contain ${tab === "engine" ? "overflow-hidden flex flex-col" : "overflow-y-auto"} ${
            apkRuntime && apkDockEnabled && user && tab !== "chat" && tab !== "engine" ? "apk-with-dock" : ""
          }`}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            stickToBottomRef.current = distanceFromBottom < 140;
            const shouldShow = distanceFromBottom > 220;
            setShowScrollToBottom((prev) => (prev === shouldShow ? prev : shouldShow));
          }}
        >
          <div className={`mx-auto flex w-full flex-col ${tab === "flow" ? "px-0 max-w-full min-h-full pb-16 pt-0" : "px-3 sm:px-5 md:px-6"} ${tab === "engine" ? "max-w-5xl h-full pb-2 pt-2 min-h-0 flex-1" : tab === "flow" ? "" : tab === "chat" ? "min-h-full max-w-3xl pb-8" : "min-h-full max-w-4xl pb-12"} ${tab === "chat" && messages.length === 0 ? "justify-center pt-2 pb-16" : tab === "engine" || tab === "flow" ? "" : "pt-6 md:pt-10"}`}>
            <AnimatePresence mode="wait">
              {tab === "chat" && (
                <motion.div
                  key="chat"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className={apkRuntime && messages.length === 0 ? "apk-native-empty-chat flex min-h-full flex-1 flex-col" : ""}
                >
                  <ChatView
                    isAuthed={isAuthed}
                    isLocked={isLocked}
                    input={input}
                    setInput={setInput}
                    attachments={attachments}
                    onRemoveAttachment={removeAttachment}
                    onAttach={() => fileInputRef.current?.click()}
                    onOpenLibraryPicker={() =>
                      openLibraryPicker((item) => {
                        const resolvedUrl = item.resolvedDataUrl || toBase64DataUrlFromItem(item) || item.dataUrl || "";
                        const isImg = item.type === "image";
                        const approxBytes = item.content ? item.content.length : Math.round((resolvedUrl.length * 3) / 4);
                        const looksCorrupted =
                          typeof item.content === "string" &&
                          (item.content.startsWith("PK\u0003\u0004") ||
                            item.content.startsWith("PK\\x03\\x04") ||
                            ((item.content.includes("word/document.xml") || item.content.includes("ppt/slides/slide") || item.content.includes("xl/workbook.xml")) &&
                              item.content.includes("PK")));
                        const hasCleanContent =
                          typeof item.content === "string" &&
                          item.content.length > 0 &&
                          !item.content.startsWith("data:") &&
                          !looksCorrupted;
                        const isExtractable =
                          !isImg &&
                          !hasCleanContent &&
                          Boolean(resolvedUrl) &&
                          /\.(docx?|docm|dotx|dotm|odt|ott|ods|ots|odp|otp|rtf|xlsx?|xlsm|xlsb|xltx|xltm|pptx?|pptm|ppsx|ppsm|potx|potm|pdf|fb2|epub|d|di)$/i.test(item.name);
                        const newAttId = crypto.randomUUID();
                        setAttachments((prev) =>
                          prev.length >= 8
                            ? prev
                            : [
                                ...prev,
                                {
                                  id: newAttId,
                                  kind: isImg ? "image" : "file",
                                  name: item.name,
                                  mimeType: item.mimeType || (isImg ? "image/png" : "text/plain"),
                                  sizeLabel: formatFileSize(Math.max(1024, approxBytes)),
                                  dataUrl: resolvedUrl,
                                  ...(isExtractable ? { parsing: true } : {}),
                                  ...(!isImg && !isExtractable
                                    ? {
                                        parsedContent: hasCleanContent
                                          ? `[File] **${item.name}** (из Library):\n\n${item.content!.slice(0, 80000)}`
                                          : `[Attachment] **${item.name}** (из Library)`,
                                      }
                                    : {}),
                                },
                              ],
                        );
                        if (isExtractable) {
                          void (async () => {
                            try {
                              const { decodeBase64DataUrlToBytes } = await import("@/lib/word-parser");
                              const decoded = decodeBase64DataUrlToBytes(resolvedUrl);
                              if (decoded) {
                                const { parseAttachment } = await import("@/lib/file-parsers");
                                const bytesCopy = new Uint8Array(decoded.bytes);
                                const file = new File([bytesCopy], item.name, {
                                  type: decoded.mime || item.mimeType || "application/octet-stream",
                                });
                                const res = await parseAttachment(file);
                                setAttachments((prev) =>
                                  prev.map((a) =>
                                    a.id === newAttId
                                      ? { ...a, parsedContent: res.content, parsing: false }
                                      : a,
                                  ),
                                );
                                return;
                              }
                            } catch {
                            }
                            setAttachments((prev) =>
                              prev.map((a) =>
                                a.id === newAttId
                                  ? { ...a, parsedContent: `[Attachment] **${item.name}** (из Library)`, parsing: false }
                                  : a,
                              ),
                            );
                          })();
                        }
                        toast.success(`${t("Attached from Library:")} ${item.name}`);
                      })
                    }
                    onRequireAuth={() => setAuthOpen(true)}
                    onLocked={() => setProfileOpen(true)}
                    isPro={subscriptionState.isPro}
                    nativeLayout={apkRuntime}
                    nativeModelLabel={MODELS.find((m) => m.id === model)?.name || "IGseek Instinct"}
                    nativePlanLabel={subscriptionState.isPro ? "Pro" : "Free"}
                    nativeAgentLabel={AGENTS.find((a) => a.id === agent)?.name || "Universal"}
                    onOpenSubscription={() => openProfileTab("subscription")}
                    thinking={thinking}
                    onToggleThinking={() => {
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      if (!thinking && !subscriptionState.isPro) {
                        toast.info(
                          lang === "ru"
                            ? "Глубокое мышление (Deep Reasoning) доступно в IGseek Pro"
                            : "Deep Reasoning mode is an IGseek Pro feature",
                        );
                        openProfileTab("subscription");
                        return;
                      }
                      setThinking((v) => !v);
                    }}
                    councilMode={councilMode}
                    onToggleCouncilMode={() => {
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      if (!councilMode && !subscriptionState.isPro) {
                        toast.info(
                          lang === "ru"
                            ? "⚔️ Совет ИИ (2 эксперта + синтез) доступен в IGseek Pro"
                            : "⚔️ AI Council (2 parallel experts + synthesis) is an IGseek Pro feature",
                        );
                        openProfileTab("subscription");
                        return;
                      }
                      setCouncilMode((v) => !v);
                    }}
                    isEnhancingPrompt={isEnhancingPrompt}
                    onEnhancePrompt={async () => {
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      const draft = input.trim();
                      if (draft.length < 3 || isEnhancingPrompt) return;
                      if (!subscriptionState.isPro) {
                        toast.info(
                          lang === "ru"
                            ? "✨ Усиление промпта в 1 клик доступно в IGseek Pro"
                            : "✨ 1-Click Magic Prompt Enhancer is an IGseek Pro feature",
                        );
                        openProfileTab("subscription");
                        return;
                      }
                      setIsEnhancingPrompt(true);
                      try {
                        let token = accessTokenRef.current.token || "";
                        if (!token) {
                          const { data } = await supabase.auth.getSession();
                          token = data.session?.access_token ?? "";
                          if (token) accessTokenRef.current = { token, fetchedAt: Date.now() };
                        }
                        const subProof = getStoredSubscriptionProof(user?.id);
                        const res = await fetch("/api/chat", {
                          method: "POST",
                          headers: {
                            "content-type": "application/json",
                            ...(token ? { authorization: `Bearer ${token}` } : {}),
                            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
                          },
                          body: JSON.stringify({
                            messages: [{ role: "user", content: draft }],
                            enhancePrompt: true,
                          }),
                        });
                        const data = await res.json().catch(() => null);
                        if (!res.ok) {
                          if (res.status === 403) openProfileTab("subscription");
                          toast.error(data?.error || (lang === "ru" ? "Не удалось усилить промпт" : "Failed to enhance prompt"));
                          return;
                        }
                        const enhanced = typeof data?.enhanced === "string" ? data.enhanced.trim() : "";
                        if (enhanced) {
                          setInput(enhanced);
                          toast.success(lang === "ru" ? "✨ Промпт усилен!" : "✨ Prompt enhanced!");
                        }
                      } catch {
                        toast.error(lang === "ru" ? "Ошибка сети при усилении промпта" : "Network error while enhancing prompt");
                      } finally {
                        setIsEnhancingPrompt(false);
                      }
                    }}
                    webSearch={webSearch}
                    onToggleWebSearch={() => {
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      setWebSearch((v) => !v);
                    }}
                    isVoiceRecording={chatVoice.isRecording}
                    isVoiceTranscribing={chatVoice.isTranscribing}
                    onToggleVoice={() => {
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      chatVoice.toggle();
                    }}
                    messages={messages}
                    isSending={isSending}
                    streamingMsgIds={streamingMsgIds}
                    onSend={sendChat}
                    onStop={stopStreaming}
                    onEdit={editMessage}
                    onUpdateText={updateMessageText}
                    onDelete={deleteMessage}
                    onRegenerate={regenerateMessage}
                    onSelectVariant={selectMessageVariant}
                    messagesEndRef={messagesEndRef}
                  />

                </motion.div>
              )}

              {tab === "flow" && (
                <TabWrap key="flow">
                  <FlowView
                    userId={user?.id ?? null}
                    isAuthed={isAuthed}
                    onRequireAuth={() => setAuthOpen(true)}
                    onOpenLibrary={() => setTab("library")}
                    projects={projects}
                    chats={chats}
                    onCreateProject={createProject}
                    agent={agent}
                    model={model}
                    sidebarOpen={sidebarOpen}
                    onToggleSidebar={() => {
                      if (window.innerWidth < 768) setMobileNavOpen((v) => !v);
                      else setSidebarOpen((v) => !v);
                    }}
                  />
                </TabWrap>
              )}

              {tab === "library" && <TabWrap key="library"><LibraryView
                isAuthed={isAuthed}
                onRequireAuth={() => setAuthOpen(true)}
                projects={projects}
                chats={chats}
                onCreateProject={createProject}
                onRenameProject={renameProject}
                onDeleteProject={deleteProject}
                onAssignChat={assignChatToProject}
                onOpenChat={(id) => { void loadChat(id); }}
                onOpenEngineChat={(id) => {
                  setActiveEngineChatId(id);
                  setTab("engine");
                }}
                onCreateEngineChatInProject={createEngineChatInProject}
                onCreateRegularChatInProject={createRegularChatInProject}
                engineChatIds={engineChatIds}
                userId={user?.id ?? null}
                onRequestConfirm={setConfirmConfig}
              /></TabWrap>}
              {tab === "saved" && <TabWrap key="saved"><SavedView
                isAuthed={isAuthed}
                onRequireAuth={() => setAuthOpen(true)}
                chats={chats.filter((c) => c.is_saved)}
                onOpenChat={(id) => { void loadChat(id); }}
                onUnsave={(id) => { void toggleSaveChat(id, false); }}
                onOpenLibrary={() => setTab("library")}
                onOpenLibraryPicker={() =>
                  openLibraryPicker((item) => {
                    const resolvedUrl = item.resolvedDataUrl || toBase64DataUrlFromItem(item) || item.dataUrl || "";
                    const isImg = item.type === "image";
                    setAttachments((prev) =>
                      prev.length >= 8
                        ? prev
                        : [
                            ...prev,
                            {
                              id: crypto.randomUUID(),
                              kind: isImg ? "image" : "file",
                              name: item.name,
                              mimeType: item.mimeType || (isImg ? "image/png" : "text/plain"),
                              sizeLabel: formatFileSize(Math.max(1024, item.content?.length || 2048)),
                              dataUrl: resolvedUrl,
                              ...(!isImg
                                ? { parsedContent: item.content ? `[File] **${item.name}** (из Library):\n\n${item.content.slice(0, 80000)}` : `[Attachment] **${item.name}**` }
                                : {}),
                            },
                          ],
                    );
                    setTab("chat");
                    toast.success(`${t("Attached from Library:")} ${item.name}`);
                  })
                }
              /></TabWrap>}

              {tab === "engine" && (
                <TabWrap key="engine" className="h-full min-h-0 flex flex-col flex-1">
                  <EngineView
                    cloudUid={!isGuest && user && user.id !== GUEST_ID ? user.id : null}
                    usageUid={usageUid}
                    model={model}
                    agent={agent}
                    activeChatId={activeEngineChatId}
                    onActiveChatChange={(id) => setActiveEngineChatId(id)}
                    onGeneratingChange={(id, gen) => {
                      setEngineGeneratingChatIds((prev) => {
                        const next = new Set(prev);
                        if (gen) next.add(id);
                        else next.delete(id);
                        return next;
                      });
                    }}
                    projects={projects}
                    chats={chats}
                    onCreateProject={createProject}
                    onAssignChat={assignChatToProject}
                    onNavigateToLibrary={() => setTab("library")}
                    onOpenLibraryPicker={(handler) => openLibraryPicker(handler)}
                    onRequestConfirm={setConfirmConfig}
                    onSaveEngineChat={(id, title, userText, asstText, currentFiles, currentMessages, targetProjectId) => {
                      if (deletedChatIdsRef.current.has(id)) return;
                      markEngineChatId(id);
                      const now = new Date().toISOString();
                      const existingChat = chats.find((c) => c.id === id);
                      const resolvedProjectId = targetProjectId !== undefined ? targetProjectId : (existingChat?.project_id ?? null);
                      setChats((prev) => {
                        const exists = prev.find((c) => c.id === id);
                        const effectiveProjectId = targetProjectId !== undefined ? targetProjectId : (exists?.project_id ?? null);
                        if (exists) {
                          return prev.map((c) => (c.id === id ? { ...c, updated_at: now, title: title || c.title, project_id: effectiveProjectId } : c));
                        }
                        return [{ id, title, updated_at: now, is_saved: false, project_id: effectiveProjectId }, ...prev];
                      });

                      try {
                        window.localStorage.setItem(
                          `igseek:engine_proj_${id}`,
                          JSON.stringify({ files: currentFiles, chatMessages: currentMessages, title, updatedAt: now })
                        );
                      } catch {}

                      if (isGuest || user?.id === GUEST_ID) {
                        const store = readGuestStore();
                        const exists = store.chats.find((c) => c.id === id);
                        const effectiveProjectId = targetProjectId !== undefined ? targetProjectId : (exists?.project_id ?? null);
                        if (!exists) {
                          store.chats.unshift({ id, title, updated_at: now, is_saved: false, project_id: effectiveProjectId });
                        } else {
                          store.chats = store.chats.map((c) => (c.id === id ? { ...c, updated_at: now, title: title || c.title, project_id: effectiveProjectId } : c));
                        }
                        store.messages[id] = currentMessages.map((m: any, idx: number) => ({
                          id: m.id,
                          role: m.role,
                          content: m.content,
                          position: idx,
                        }));
                        writeGuestStore(store);
                      } else if (user) {
                        void saveCloudEngineProject(user.id, {
                          id,
                          title,
                          projectId: resolvedProjectId,
                          files: currentFiles,
                          chatMessages: currentMessages,
                        });
                        void (async () => {
                          const { data: existing } = await supabase.from("chats").select("id, project_id").eq("id", id).maybeSingle();
                          const effectiveProjectId = targetProjectId !== undefined ? targetProjectId : (existing?.project_id ?? null);
                          if (existing) {
                            await supabase.from("chats").update({ title, updated_at: now, project_id: effectiveProjectId, chat_type: "engine" }).eq("id", id);
                          } else {
                            await supabase.from("chats").insert({ id, title, user_id: user.id, updated_at: now, project_id: effectiveProjectId, chat_type: "engine" });
                          }
                        })();
                      }
                    }}
                  />
                </TabWrap>
              )}
              {tab === "wave" && (
                <TabWrap key="wave">
                  <WaveView
                    onGoToChat={() => setTab("chat")}
                    onOpenLibrary={() => setTab("library")}
                    nativeLayout={apkRuntime}
                    isVoiceRecording={chatVoice.isRecording}
                    isVoiceTranscribing={chatVoice.isTranscribing}
                    isSending={isSending}
                    latestAssistant={messages.at(-1)?.role === "assistant" ? messages.at(-1) : undefined}
                    replyPending={waveReplyPending}
                    onReplyHandled={() => setWaveReplyPending(false)}
                    onToggleVoice={() => {
                      if (!chatVoice.isRecording && !chatVoice.isTranscribing) {
                        waveDictationDraftRef.current = input;
                        setWaveReplyPending(false);
                      }
                      chatVoice.toggle();
                    }}
                  />
                </TabWrap>
              )}
              {tab === "local" && <TabWrap key="local"><LocalView nativeLayout={apkRuntime} /></TabWrap>}
              {tab === "docs" && <TabWrap key="docs"><DocsView onOpenLibrary={() => setTab("library")} /></TabWrap>}
            </AnimatePresence>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="*/*"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void attachFiles(files);
          }}
        />

        {tab === "chat" && messages.length > 0 && (
          <div className="relative shrink-0 z-30 px-3 sm:px-5 pt-2 bg-gradient-to-t from-background via-background/95 to-background/80 backdrop-blur-md igseek-safe-bottom">
            <AnimatePresence>
              {showScrollToBottom && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.16 }}
                  className="pointer-events-none absolute -top-11 inset-x-0 flex justify-center"
                >
                  <button
                    type="button"
                    onClick={() => {
                      stickToBottomRef.current = true;
                      setShowScrollToBottom(false);
                      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
                    }}
                    aria-label={t("Scroll to bottom")}
                    className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/90 dark:border-white/15 bg-white/95 dark:bg-[#1a1a1f]/95 text-zinc-700 dark:text-zinc-200 shadow-sm hover:bg-zinc-100 dark:hover:bg-[#24242b] transition-colors cursor-pointer"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="mx-auto w-full max-w-3xl">
              <LongTextModal
                isOpen={composerLongTextOpen}
                title={t("Message text")}
                subtitle={t("Draft before sending")}
                initialText={input}
                onClose={() => setComposerLongTextOpen(false)}
                onSave={(next) => {
                  setInput(next);
                  toast.success(t("Draft updated"));
                }}
              />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isAuthed) { setAuthOpen(true); return; }
                  if (isLocked) { setProfileOpen(true); return; }
                  if (isSending) return;
                  sendChat(input);
                }}
                className="igseek-chat-composer relative flex flex-col rounded-[24px] border border-zinc-200/90 dark:border-white/[0.11] bg-white/95 dark:bg-[#151518]/95 shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:shadow-[0_6px_28px_rgba(0,0,0,0.35)] focus-within:border-zinc-400 dark:focus-within:border-white/25 transition-colors w-full min-w-0"
              >
                {attachments.length > 0 && (
                  <ComposerAttachmentsTray
                    attachments={attachments}
                    onRemove={removeAttachment}
                    embedded
                  />
                )}
                <textarea
                  ref={composerRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onInput={syncComposerHeight}
                  onFocus={(e) => {
                    if (!isAuthed) { e.target.blur(); setAuthOpen(true); }
                    else if (isLocked) { e.target.blur(); setProfileOpen(true); }
                  }}
                  onKeyDown={(e) => {
                    // On touch keyboards Enter is the only practical way to insert a
                    // paragraph. Keep Enter-to-send only for desktop keyboards.
                    const isTouchKeyboard =
                      typeof navigator !== "undefined" &&
                      (navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)")?.matches);
                    if (e.key === "Enter" && !e.shiftKey && !isTouchKeyboard) {
                      e.preventDefault();
                      if (!isAuthed) { setAuthOpen(true); return; }
                      if (isLocked) { setProfileOpen(true); return; }
                      if (!isSending) sendChat(input);
                    }
                  }}
                  rows={1}
                  readOnly={!isAuthed || isLocked}
                  placeholder={
                    !isAuthed
                      ? t("Sign in to start chatting…")
                      : t("Напишите сообщение или задачу…")
                  }
                  className="w-full min-w-0 min-h-[44px] max-h-[184px] resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-[1.5] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 pb-2.5 pt-1">
                  <ComposerToolsWrap className={apkRuntime ? "apk-tools-details" : "apk-tools-details--web"}>
                    {apkRuntime && <summary aria-label={t("Tools & attachments")} title={t("Tools & attachments")}><Plus className="h-5 w-5" /></summary>}
                    <div className="apk-tools-menu-content flex flex-wrap items-center gap-1 min-w-0" onClick={(event) => { if (apkRuntime && (event.target as HTMLElement).closest("button")) event.currentTarget.closest("details")?.removeAttribute("open"); }}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        fileInputRef.current?.click();
                      }}
                      title={t("Attach file")}
                      aria-label={t("Attach file")}
                      className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <Paperclip className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        openLibraryPicker((item) => {
                          const resolvedUrl = item.resolvedDataUrl || toBase64DataUrlFromItem(item) || item.dataUrl || "";
                          const isImg = item.type === "image";
                          const approxBytes = item.content ? item.content.length : Math.round((resolvedUrl.length * 3) / 4);
                          setAttachments((prev) =>
                            prev.length >= 8
                              ? prev
                              : [
                                  ...prev,
                                  {
                                    id: crypto.randomUUID(),
                                    kind: isImg ? "image" : "file",
                                    name: item.name,
                                    mimeType: item.mimeType || (isImg ? "image/png" : "text/plain"),
                                    sizeLabel: formatFileSize(Math.max(1024, approxBytes)),
                                    dataUrl: resolvedUrl,
                                    ...(!isImg
                                      ? {
                                          parsedContent: item.content
                                            ? `[File] **${item.name}** (из Library):\n\n${item.content.slice(0, 80000)}`
                                            : `[Attachment] **${item.name}** (из Library)`,
                                        }
                                      : {}),
                                  },
                                ],
                          );
                          toast.success(`${t("Attached from Library:")} ${item.name}`);
                        });
                      }}
                      title={t("Select from Library")}
                      aria-label={t("Select from Library")}
                      className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        chatVoice.toggle();
                      }}
                      disabled={chatVoice.isTranscribing}
                      aria-pressed={chatVoice.isRecording}
                      aria-label={
                        chatVoice.isTranscribing
                          ? t("Transcribing…")
                          : chatVoice.isRecording
                            ? t("Stop recording")
                            : t("Voice input")
                      }
                      title={
                        chatVoice.isTranscribing
                          ? t("Transcribing…")
                          : chatVoice.isRecording
                            ? t("Stop recording")
                            : t("Voice input")
                      }
                      className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        chatVoice.isRecording
                          ? "bg-red-500/15 text-red-600 dark:bg-red-500/20 dark:text-red-400 ring-2 ring-red-500/30 animate-pulse"
                          : chatVoice.isTranscribing
                            ? "bg-zinc-900/10 text-zinc-900 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                            : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      {chatVoice.isTranscribing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : chatVoice.isRecording ? (
                        <MicOff className="h-4 w-4" />
                      ) : (
                        <Mic className="h-4 w-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        if (!thinking && !subscriptionState.isPro) {
                          toast.info(
                            lang === "ru"
                              ? "Глубокое мышление (Deep Reasoning) доступно в IGseek Pro"
                              : "Deep Reasoning mode is an IGseek Pro feature",
                          );
                          openProfileTab("subscription");
                          return;
                        }
                        setThinking((v) => !v);
                      }}
                      title={thinking ? t("Reasoner on") : t("Reasoner off")}
                      aria-label={thinking ? t("Reasoner on") : t("Reasoner off")}
                      aria-pressed={thinking}
                      className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                        thinking
                          ? "bg-zinc-900/10 text-zinc-950 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                          : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      <Brain className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        if (!councilMode && !subscriptionState.isPro) {
                          toast.info(
                            lang === "ru"
                              ? "⚔️ Совет ИИ (2 эксперта + синтез) доступен в IGseek Pro"
                              : "⚔️ AI Council (2 parallel experts + synthesis) is an IGseek Pro feature",
                          );
                          openProfileTab("subscription");
                          return;
                        }
                        setCouncilMode((v) => !v);
                      }}
                      title={
                        lang === "ru"
                          ? councilMode
                            ? "Совет ИИ включён (2 эксперта + синтез)"
                            : "Совет ИИ — Pro (2 эксперта + синтез)"
                          : councilMode
                            ? "AI Council on (2 experts + synthesis)"
                            : "AI Council — Pro (2 experts + synthesis)"
                      }
                      aria-label={lang === "ru" ? "Совет ИИ" : "AI Council"}
                      aria-pressed={councilMode}
                      className={`flex h-8 sm:h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2 sm:px-2.5 transition-colors cursor-pointer ${
                        councilMode
                          ? "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/35 dark:bg-amber-400/15 dark:text-amber-300"
                          : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      <Users className="h-4 w-4 shrink-0" />
                      {councilMode && (
                        <span className="hidden sm:inline text-[11px] font-semibold">
                          {lang === "ru" ? "Совет ИИ" : "Council"}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isAuthed) { setAuthOpen(true); return; }
                        if (isLocked) { setProfileOpen(true); return; }
                        setWebSearch((v) => !v);
                      }}
                      title={webSearch ? t("Web search on") : t("Web search off")}
                      aria-label={webSearch ? t("Web search on") : t("Web search off")}
                      aria-pressed={webSearch}
                      className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                        webSearch
                          ? "bg-zinc-900/10 text-zinc-950 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                          : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      <Globe className="h-4 w-4" />
                    </button>
                    </div>
                  </ComposerToolsWrap>

                  <div className="flex shrink-0 items-center gap-1.5 ml-auto">
                    {input.trim().length >= 3 && !isSending && (
                      <button
                        type="button"
                        disabled={isEnhancingPrompt}
                        onClick={async () => {
                          if (!isAuthed) { setAuthOpen(true); return; }
                          if (isLocked) { setProfileOpen(true); return; }
                          if (!subscriptionState.isPro) {
                            toast.info(
                              lang === "ru"
                                ? "✨ Усиление промпта в 1 клик доступно в IGseek Pro"
                                : "✨ 1-Click Magic Prompt Enhancer is an IGseek Pro feature",
                            );
                            openProfileTab("subscription");
                            return;
                          }
                          if (isEnhancingPrompt) return;
                          setIsEnhancingPrompt(true);
                          try {
                            let token = accessTokenRef.current.token || "";
                            if (!token) {
                              const { data } = await supabase.auth.getSession();
                              token = data.session?.access_token ?? "";
                              if (token) accessTokenRef.current = { token, fetchedAt: Date.now() };
                            }
                            const subProof = getStoredSubscriptionProof(user?.id);
                            const res = await fetch("/api/chat", {
                              method: "POST",
                              headers: {
                                "content-type": "application/json",
                                ...(token ? { authorization: `Bearer ${token}` } : {}),
                                ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
                              },
                              body: JSON.stringify({
                                messages: [{ role: "user", content: input.trim() }],
                                enhancePrompt: true,
                              }),
                            });
                            const data = await res.json().catch(() => null);
                            if (!res.ok) {
                              if (res.status === 403) openProfileTab("subscription");
                              toast.error(data?.error || (lang === "ru" ? "Не удалось усилить промпт" : "Failed to enhance prompt"));
                              return;
                            }
                            const enhanced = typeof data?.enhanced === "string" ? data.enhanced.trim() : "";
                            if (enhanced) {
                              setInput(enhanced);
                              toast.success(lang === "ru" ? "✨ Промпт усилен!" : "✨ Prompt enhanced!");
                            }
                          } catch {
                            toast.error(lang === "ru" ? "Ошибка сети при усилении промпта" : "Network error while enhancing prompt");
                          } finally {
                            setIsEnhancingPrompt(false);
                          }
                        }}
                        title={lang === "ru" ? "✨ Усилить промпт в 1 клик (Pro)" : "✨ Enhance prompt in 1 click (Pro)"}
                        aria-label={lang === "ru" ? "Усилить промпт" : "Enhance prompt"}
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isEnhancingPrompt ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    {isLongTextOverLimit(input) && (
                      <button
                        type="button"
                        onClick={() => setComposerLongTextOpen(true)}
                        title={`${t("Full text")} (${countTextLines(input)})`}
                        aria-label={t("Full text")}
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isSending ? (
                      <button
                        type="button"
                        onClick={stopStreaming}
                        title={t("Stop generation")}
                        aria-label={t("Stop generation")}
                        className="flex h-8 sm:h-9 px-3 shrink-0 items-center justify-center gap-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold transition-all active:scale-95 cursor-pointer shadow-sm"
                      >
                        <Square className="h-3 w-3 shrink-0" fill="currentColor" />
                        <span>{t("Stop")}</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={attachments.some((a) => a.parsing) || (isAuthed && !input.trim() && !attachments.length)}
                        title={isAuthed ? t("Send") : t("Sign in to send")}
                        aria-label={isAuthed ? t("Send") : t("Sign in to send")}
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* APK runtime only: native IGseek dock (Chat / Flow / Library / Engine / More). */}
        {apkRuntime && apkDockEnabled && user && tab !== "chat" && (
          <ApkDock
            activeTab={tab}
            lang={lang}
            onSelectTab={(next) => {
              setTab(next);
              setMobileNavOpen(false);
            }}
            onOpenMenu={() => setMobileNavOpen(true)}
          />
        )}
      </main>

      {apkRuntime && (
        <ApkModelAgentSheet
          open={modelSheetOpen}
          lang={lang}
          isPro={subscriptionState.isPro}
          model={model}
          agent={agent}
          models={MODELS}
          agents={AGENTS}
          onClose={() => setModelSheetOpen(false)}
          onSelectModel={(next) => setModel(next as ModelId)}
          onSelectAgent={(next) => setAgent(next as AgentId)}
          onOpenPro={() => openProfileTab("subscription")}
        />
      )}
      <AnimatePresence>{authOpen && <AuthModal onClose={() => setAuthOpen(false)} onAuthed={handleAuthed} />}</AnimatePresence>
      {assistantOpen && user && !isGuest && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-background/90 text-sm">Загружаем помощника…</div>}>
          <AssistantPanel key={user.id} nativeLayout={apkRuntime} onClose={() => setAssistantOpen(false)} />
        </Suspense>
      )}
      <AnimatePresence>
        {profileOpen && user && (
          <ProfileModal
            user={user}
            isGuest={isGuest}
            usageUid={usageUid}
            initialTab={profileInitialTab}
            subscription={subscriptionState}
            getToken={getSubscriptionAuthToken}
            onSubscriptionChange={(next) => applySubscriptionState(next, user.id)}
            onRequestAuth={() => {
              setProfileOpen(false);
              setAuthOpen(true);
            }}
            onClose={() => setProfileOpen(false)}
            onOpenDrawer={() => { setProfileOpen(false); setMobileNavOpen(true); }}
            onOpenAssistant={() => { setProfileOpen(false); if (isGuest) setAuthOpen(true); else setAssistantOpen(true); }}
            nativeLayout={apkRuntime}
            onLanguageChange={setLang}
            onSignOut={signOut}
            onUpdate={updateUser}
            model={model}
            onModelChange={setModel}
            onAgentChange={(nextAgent) => setAgent(nextAgent as AgentId)}
            onSaveCloudPrefs={(patch) => {
              if (!isGuest && user.id !== GUEST_ID) {
                void supabase.from("profiles").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", user.id);
              }
            }}
            onRequestConfirm={setConfirmConfig}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {memoryOpen && user && (
          <MemoryModal onClose={() => setMemoryOpen(false)} lang={lang} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {gmailAuthOpen && (
          <GmailAuthModal
            onClose={() => setGmailAuthOpen(false)}
            onConnected={() => {
              setPendingGmailAction(null);
            }}
            pendingEmail={pendingGmailAction}
          />
        )}
      </AnimatePresence>
      <LibraryPickerModal
        open={libraryPickerOpen}
        onClose={() => setLibraryPickerOpen(false)}
        userId={user?.id ?? null}
        chats={chats}
        projects={projects}
        t={t}
        actionLabel={t("Select")}
        onSelect={(item) => {
          libraryPickerCallbackRef.current?.(item);
        }}
      />
      <ConfirmModal config={confirmConfig} onClose={() => setConfirmConfig(null)} />
      <AnimatePresence>
        {user && !isGuest && needsAccentOnboarding && (
          <AccentOnboardingModal
            theme={theme}
            onConfirm={async (pickedAccent) => {
              setAccent(pickedAccent);
              applyAccent(pickedAccent, theme);
              pendingOnboardingUidRef.current = null;
              setNeedsAccentOnboarding(false);
              try {
                await supabase
                  .from("profiles")
                  .update({
                    accent: pickedAccent,
                    needs_accent_onboarding: false,
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", user.id);
              } catch {
              }
              toast.success(t("Accent color saved"));
              if (!subscriptionState.isPro && !hasSeenRegistrationProOffer(user.id)) {
                setShowRegProOffer(true);
              }
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {user && !isGuest && !needsAccentOnboarding && showRegProOffer && !subscriptionState.isPro && (
          <RegistrationProOfferModal
            uid={user.id}
            email={user.email}
            t={t}
            getToken={getSubscriptionAuthToken}
            onDismiss={() => {
              markRegistrationProOfferSeen(user.id);
              setShowRegProOffer(false);
            }}
            onSubscriptionChange={(next) => {
              applySubscriptionState(next, user.id);
              markRegistrationProOfferSeen(user.id);
              setShowRegProOffer(false);
            }}
          />
        )}
      </AnimatePresence>

    </div>
    </TContext.Provider>
  );
}

type ChatAttachmentItem = {
  id: string;
  kind: "image" | "file";
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataUrl: string;
  parsedContent?: string;
  parsing?: boolean;
};

function ComposerAttachmentsTray({
  attachments,
  onRemove,
  className = "",
  embedded = false,
}: {
  attachments: ChatAttachmentItem[];
  onRemove: (id: string) => void;
  className?: string;
  embedded?: boolean;
}) {
  const t = useT();
  if (!attachments.length) return null;

  const isCodeFile = (name: string) => {
    const ext = (name.split(".").pop() || "").toLowerCase();
    return ["js", "jsx", "ts", "tsx", "py", "json", "html", "css", "scss", "sql", "sh", "yaml", "yml", "xml", "md", "go", "rs", "java", "cpp", "c", "php"].includes(ext);
  };

  return (
    <div
      className={`${
        embedded
          ? "flex max-h-36 flex-wrap items-center gap-2 overflow-y-auto border-b border-zinc-100 dark:border-white/[0.06] px-3 pt-3 pb-2"
          : "flex max-h-36 flex-wrap items-center gap-2 overflow-y-auto rounded-[20px] border border-zinc-200/90 dark:border-white/10 bg-white/95 dark:bg-[#151518]/95 p-2.5 shadow-sm"
      } ${className}`}
    >
      {attachments.map((a) =>
        a.kind === "image" ? (
          <div
            key={a.id}
            className="group/att relative h-14 w-14 shrink-0 overflow-hidden rounded-[14px] border border-zinc-200/80 dark:border-white/10 bg-zinc-100 dark:bg-[#1c1c20]"
            title={a.name}
          >
            <img src={a.dataUrl} alt={a.name} className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-1 py-0.5 text-[9px] font-medium text-white truncate">
              {a.name}
            </div>
            <button
              type="button"
              onClick={() => onRemove(a.id)}
              title={t("Remove")}
              className="absolute right-1 top-1 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-black/75 hover:bg-black text-white transition-colors cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        ) : (
          <div
            key={a.id}
            className="relative flex items-center gap-2 rounded-[14px] border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04] pl-2.5 pr-7 py-1.5 max-w-[220px] sm:max-w-[250px] min-w-0"
            title={a.name}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-200/80 dark:border-white/10 bg-white dark:bg-white/[0.06] text-zinc-700 dark:text-[var(--brand)]">
              {a.parsing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isCodeFile(a.name) ? (
                <FileCode className="h-3.5 w-3.5" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
            </div>
            <div className="min-w-0 flex-1 text-left">
              <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {a.name}
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                {a.parsing
                  ? t("Reading file…")
                  : `${(a.name.split(".").pop() || "FILE").toUpperCase()} · ${a.sizeLabel}`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRemove(a.id)}
              title={t("Remove")}
              className="absolute right-1.5 top-1.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-zinc-200/80 hover:bg-zinc-300 dark:bg-white/10 dark:hover:bg-white/20 text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        ),
      )}
    </div>
  );
}

function TabWrap({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16, filter: "blur(12px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
      exit={{ opacity: 0, y: -8, filter: "blur(10px)" }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function ChatView({
  isAuthed,
  isLocked,
  input,
  setInput,
  attachments,
  onRemoveAttachment,
  onAttach,
  onOpenLibraryPicker,
  onRequireAuth,
  onLocked,
  isPro = false,
  onOpenSubscription,
  thinking = false,
  onToggleThinking,
  councilMode = false,
  onToggleCouncilMode,
  isEnhancingPrompt = false,
  onEnhancePrompt,
  webSearch = false,
  onToggleWebSearch,
  isVoiceRecording = false,
  isVoiceTranscribing = false,
  onToggleVoice,
  messages,
  isSending,
  streamingMsgIds,
  onSend,
  onStop,
  onEdit,
  onUpdateText,
  onDelete,
  onRegenerate,
  onSelectVariant,
  messagesEndRef,
  nativeLayout = false,
  nativeModelLabel = "IGseek Instinct",
  nativePlanLabel = "Free",
  nativeAgentLabel = "Universal",
}: {
  isAuthed: boolean;
  isLocked: boolean;
  input: string;
  setInput: (v: string) => void;
  attachments: ChatAttachmentItem[];
  onRemoveAttachment: (id: string) => void;
  onAttach: () => void;
  onOpenLibraryPicker?: () => void;
  onRequireAuth: () => void;
  onLocked: () => void;
  isPro?: boolean;
  onOpenSubscription?: () => void;
  thinking?: boolean;
  onToggleThinking?: () => void;
  councilMode?: boolean;
  onToggleCouncilMode?: () => void;
  isEnhancingPrompt?: boolean;
  onEnhancePrompt?: () => void;
  webSearch?: boolean;
  onToggleWebSearch?: () => void;
  isVoiceRecording?: boolean;
  isVoiceTranscribing?: boolean;
  onToggleVoice?: () => void;
  messages: ChatMessage[];
  isSending: boolean;
  streamingMsgIds?: Set<string>;
  onSend: (text: string) => void;
  onStop?: () => void;
  onEdit: (msgId: string, newText: string) => void;
  onUpdateText?: (msgId: string, newText: string) => void;
  onDelete: (msgId: string) => void;
  onRegenerate?: (msgId: string) => void;
  onSelectVariant?: (msgId: string, variantIdx: number) => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  nativeLayout?: boolean;
  nativeModelLabel?: string;
  nativePlanLabel?: string;
  nativeAgentLabel?: string;
}) {
  const t = useT();
  const lang = useLang();
  const isEn = lang === "en";
  const [heroLongTextOpen, setHeroLongTextOpen] = useState(false);
  const [showWelcomeCards, setShowWelcomeCards] = useState(() => {
    try { return window.localStorage.getItem("igseek:apk:welcomeCards") !== "0"; } catch { return true; }
  });
  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string; value?: boolean }>).detail;
      if (detail?.key === "welcomeCards") setShowWelcomeCards(Boolean(detail.value));
    };
    window.addEventListener("igseek:apk-preferences-changed", sync);
    return () => window.removeEventListener("igseek:apk-preferences-changed", sync);
  }, []);
  const heroComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const syncHeroComposerHeight = useAutoResizeTextarea(heroComposerRef, input, {
    maxViewportFraction: 0.4,
    maxHeightPx: 184,
    deps: [messages.length === 0],
  });
  const [welcomeChips, setWelcomeChips] = useState<
    Array<{
      icon: any;
      label: string;
      hint?: string;
      prompt: string;
      category: string;
      color: string;
    }>
  >([]);

  useEffect(() => {
    if (nativeLayout) {
      const nativePool = isEn
        ? [
            { icon: ChartSpline, label: "Analyze trends", hint: "in your niche this week", prompt: "Analyze the biggest emerging trends in tech and AI productivity this week", category: "Analytics", color: "apk-chip-icon apk-chip-icon--trends" },
            { icon: CodeXml, label: "Write clean code", hint: "architecture & edge cases", prompt: "Write a clean TypeScript utility with strong types and edge-case handling", category: "Code", color: "apk-chip-icon apk-chip-icon--code" },
            { icon: RouteIcon, label: "Build a roadmap", hint: "14-day focused plan", prompt: "Create a structured 14-day roadmap to launch a side project from scratch", category: "Planning", color: "apk-chip-icon apk-chip-icon--plan" },
            { icon: WandSparkles, label: "Brainstorm ideas", hint: "fresh angles & concepts", prompt: "Give me 5 original product ideas that solve real everyday problems", category: "Ideas", color: "apk-chip-icon apk-chip-icon--ideas" },
          ]
        : [
            { icon: BookOpen, label: "Объясни просто", hint: "сложные темы на примерах", prompt: "Объясни простыми словами, как работают нейросети и трансформеры", category: "Обучение", color: "apk-chip-icon apk-chip-icon--trends" },
            { icon: CodeXml, label: "Напиши код", hint: "чисто и с разбором", prompt: "Напиши чистый и современный скрипт с разбором архитектуры и крайних случаев", category: "Код", color: "apk-chip-icon apk-chip-icon--code" },
            { icon: RouteIcon, label: "Составь план", hint: "пошагово с приоритетами", prompt: "Составь пошаговый план запуска IT-проекта на 14 дней с приоритетами", category: "Планирование", color: "apk-chip-icon apk-chip-icon--plan" },
            { icon: WandSparkles, label: "Придумай идеи", hint: "свежие решения и концепты", prompt: "Предложи 5 свежих идей для продукта, которые реально решают повседневные задачи", category: "Идеи", color: "apk-chip-icon apk-chip-icon--ideas" },
          ];
      setWelcomeChips(nativePool);
      return;
    }

    const pool = [
      {
        icon: TrendingUp,
        label: "Weekly trend analysis",
        prompt: "Find and analyze the key trends in my niche for this week",
        category: "Analytics",
        color: "bg-[var(--brand-soft)] text-[var(--brand)]",
      },
      {
        icon: MailIcon,
        label: "Birthday card via Gmail",
        prompt: "Generate a birthday card and send it to my mom via Gmail",
        category: "Email",
        color: "bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-400",
      },
      {
        icon: FileText,
        label: "Send report to boss",
        prompt: "Read the report from memory and send it to my boss via email",
        category: "Reports",
        color: "bg-blue-500/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400",
      },
      {
        icon: CalendarIcon,
        label: "Schedule a meeting",
        prompt: "Schedule a meeting tomorrow at 15:00 in Google Calendar",
        category: "Calendar",
        color: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
      },
      {
        icon: CheckSquareIcon,
        label: "Task list in Tasks",
        prompt: "Add tasks for today in Google Tasks: 1. Review code 2. Send report",
        category: "Tasks",
        color: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
      },
      {
        icon: ImageIcon,
        label: "Generate AI art",
        prompt: "Generate futuristic concept art of a neon city of the future",
        category: "AI Art",
        color: "bg-purple-500/10 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400",
      },
      {
        icon: Code2,
        label: "TypeScript service",
        prompt: "Write an efficient TypeScript module for parallel data processing",
        category: "Code",
        color: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-300",
      },
      {
        icon: Globe,
        label: "AI news summary",
        prompt: "Find the latest news about artificial intelligence today",
        category: "Web search",
        color: "bg-green-500/10 text-green-600 dark:text-green-300",
      },
      {
        icon: Brain,
        label: "Attachments & memory",
        prompt: "Read my recent attachments from memory and summarize the key points",
        category: "Memory",
        color: "bg-pink-500/10 text-pink-600 dark:text-pink-300",
      },
      {
        icon: Zap,
        label: "Marketing strategy",
        prompt: "Create a step-by-step plan for launching a product and acquiring customers",
        category: "Strategy",
        color: "bg-orange-500/10 text-orange-600 dark:text-orange-300",
      },
      {
        icon: Users,
        label: "Competitor audit",
        prompt: "Run a quick audit of key competitors and their market positioning",
        category: "Analysis",
        color: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300",
      },
      {
        icon: Hash,
        label: "Content topics",
        prompt: "Suggest 5 high-impact topics for this week's content plan",
        category: "Content",
        color: "bg-rose-500/10 text-rose-600 dark:text-rose-300",
      },
    ];
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    setWelcomeChips(shuffled.slice(0, 4));
  }, [nativeLayout, isEn]);

  const guard = (): boolean => {
    if (!isAuthed) { onRequireAuth(); return false; }
    if (isLocked) { onLocked(); return false; }
    return true;
  };

  const submit = (text: string) => {
    const value = text.trim();
    if (!guard() || (!value && !attachments.length)) return;
    onSend(value);
  };

  if (messages.length > 0) {
    return (
      <div className="apk-chat-feed ig-chat-feed flex flex-col gap-5 sm:gap-6 w-full min-w-0 max-w-full">
        {messages.map((m, i) => (
          <MessageBubble
            key={m.id}
            message={m}
            isStreamingLast={Boolean(streamingMsgIds?.has(m.id)) || (isSending && i === messages.length - 1 && m.role === "assistant")}
            isPro={isPro}
            onOpenSubscription={onOpenSubscription}
            onEdit={onEdit}
            onUpdateText={onUpdateText}
            onDelete={onDelete}
            onRegenerate={onRegenerate}
            onSelectVariant={onSelectVariant}
            disableRegenerate={isSending}
          />
        ))}
        <div ref={messagesEndRef} />
      </div>
    );
  }

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className={`igseek-chat-welcome relative z-10 flex flex-col items-center text-center w-full max-w-[720px] mx-auto px-0 sm:px-2 ${nativeLayout ? "apk-chat-welcome flex-1 min-h-full" : ""}`}
      >
        {!nativeLayout && <AmbientMist />}
        <div className="relative z-[1] mb-7 mt-4 flex items-center justify-center dark:drop-shadow-[0_0_28px_var(--brand-glow-shadow)]">
          <PortalRings size={nativeLayout ? 120 : 150} />
          <span
            role="img"
            aria-label="IGseek"
            className={`logo-mark relative ${nativeLayout ? "h-16 w-16" : "fx-logo-in h-14 w-14"}`}
            style={{ WebkitMaskImage: `url(${logoAsset})`, maskImage: `url(${logoAsset})` }}
          />
        </div>

        <h1 className={nativeLayout
          ? "apk-chat-welcome-title text-[25px] sm:text-[28px] font-semibold tracking-tight text-zinc-900 dark:text-white"
          : "ig-welcome-title font-display text-[32px] sm:text-[40px] md:text-[46px] leading-[1.12] text-zinc-900 dark:text-white font-normal tracking-[-0.02em] text-balance"}
        >
          {nativeLayout
            ? (isEn ? "How can I help today?" : "Чем помочь сегодня?")
            : <>
                {t("What are we").split(" ").map((w, i) => (
                  <Fragment key={`w-${i}`}><BlurWord index={i} delay={0.25}>{w}</BlurWord>{" "}</Fragment>
                ))}
                <BlurWord index={3} delay={0.25} className="font-serif italic text-black dark:text-[var(--brand)] font-normal">{t("seeking")}</BlurWord>{" "}
                <BlurWord index={4} delay={0.25}>{t("today?")}</BlurWord>
              </>}
        </h1>

        <p className={`igseek-chat-welcome__intro relative z-[1] ${nativeLayout ? "" : "fx-rise fx-rise-2"} ${nativeLayout
          ? "mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400"
          : "mt-4 max-w-[480px] text-[14px] md:text-[15px] leading-relaxed text-zinc-500 dark:text-zinc-400"}`}
        >
          {nativeLayout
            ? `${nativeModelLabel} · ${nativePlanLabel} · ${nativeAgentLabel}`
            : t("Your AI research assistant — explore ideas, analyze signals, and create content that actually performs.")}
        </p>

        <div className={`relative z-[1] mt-8 flex w-full max-w-none flex-col ${nativeLayout ? "" : "fx-rise fx-rise-3"}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isSending) return;
              submit(input);
            }}
            className="igseek-chat-composer flex flex-col w-full min-w-0 rounded-[24px] border border-zinc-200/90 dark:border-white/[0.11] bg-white/95 dark:bg-[#151518]/95 shadow-[0_2px_18px_rgba(0,0,0,0.05)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.38)] focus-within:border-zinc-400 dark:focus-within:border-white/25 transition-colors"
          >
            {attachments.length > 0 && (
              <ComposerAttachmentsTray
                attachments={attachments}
                onRemove={onRemoveAttachment}
                embedded
              />
            )}
            <textarea
              ref={heroComposerRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onInput={syncHeroComposerHeight}
              onKeyDown={(e) => {
                const isTouchKeyboard =
                  typeof navigator !== "undefined" &&
                  (navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)")?.matches);
                if (e.key === "Enter" && !e.shiftKey && !isTouchKeyboard) {
                  e.preventDefault();
                  if (!isSending) submit(input);
                }
              }}
              onFocus={(e) => {
                if (!isAuthed) { e.currentTarget.blur(); onRequireAuth(); }
                else if (isLocked) { e.currentTarget.blur(); onLocked(); }
              }}
              rows={1}
              readOnly={!isAuthed || isLocked}
              placeholder={
                !isAuthed
                  ? t("Sign in to start chatting…")
                  : t("Напишите сообщение или задачу…")
              }
              className="w-full min-w-0 min-h-[44px] max-h-[184px] resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-[1.5] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none text-left"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 pb-2.5 pt-1">
              <details className="apk-tools-details apk-tools-details--web">
                <summary aria-label={t("Tools & attachments")} title={t("Tools & attachments")}><Plus className="h-5 w-5" /></summary>
                <div className="apk-tools-menu-content flex flex-wrap items-center gap-1 min-w-0" onClick={(event) => { if (nativeLayout && (event.target as HTMLElement).closest("button")) event.currentTarget.closest("details")?.removeAttribute("open"); }}>
                <button
                  type="button"
                  onClick={() => { if (guard()) onAttach(); }}
                  title={t("Attach file")}
                  aria-label={t("Attach file")}
                  className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                {onOpenLibraryPicker && (
                  <button
                    type="button"
                    onClick={() => { if (guard()) onOpenLibraryPicker(); }}
                    title={t("Select from Library")}
                    aria-label={t("Select from Library")}
                    className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4" />
                  </button>
                )}
                {onToggleVoice && (
                  <button
                    type="button"
                    onClick={() => { if (guard()) onToggleVoice(); }}
                    disabled={isVoiceTranscribing}
                    aria-pressed={isVoiceRecording}
                    aria-label={
                      isVoiceTranscribing
                        ? t("Transcribing…")
                        : isVoiceRecording
                          ? t("Stop recording")
                          : t("Voice input")
                    }
                    title={
                      isVoiceTranscribing
                        ? t("Transcribing…")
                        : isVoiceRecording
                          ? t("Stop recording")
                          : t("Voice input")
                    }
                    className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                      isVoiceRecording
                        ? "bg-red-500/15 text-red-600 dark:bg-red-500/20 dark:text-red-400 ring-2 ring-red-500/30 animate-pulse"
                        : isVoiceTranscribing
                          ? "bg-zinc-900/10 text-zinc-900 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                          : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                    }`}
                  >
                    {isVoiceTranscribing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isVoiceRecording ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                )}
                {onToggleThinking && (
                  <button
                    type="button"
                    onClick={() => { if (guard()) onToggleThinking(); }}
                    title={thinking ? t("Reasoner on") : t("Reasoner off")}
                    aria-label={thinking ? t("Reasoner on") : t("Reasoner off")}
                    aria-pressed={thinking}
                    className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      thinking
                        ? "bg-zinc-900/10 text-zinc-950 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                        : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                    }`}
                  >
                    <Brain className="h-4 w-4" />
                  </button>
                )}
                {onToggleCouncilMode && (
                  <button
                    type="button"
                    onClick={() => { if (guard()) onToggleCouncilMode(); }}
                    title={councilMode ? "Совет ИИ включён (2 эксперта + синтез)" : "Совет ИИ — Pro (2 эксперта + синтез)"}
                    aria-label="AI Council"
                    aria-pressed={councilMode}
                    className={`flex h-8 sm:h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2 sm:px-2.5 transition-colors cursor-pointer ${
                      councilMode
                        ? "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/35 dark:bg-amber-400/15 dark:text-amber-300"
                        : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                    }`}
                  >
                    <Users className="h-4 w-4 shrink-0" />
                    {councilMode && <span className="hidden sm:inline text-[11px] font-semibold">Совет ИИ</span>}
                  </button>
                )}
                {onToggleWebSearch && (
                  <button
                    type="button"
                    onClick={() => { if (guard()) onToggleWebSearch(); }}
                    title={webSearch ? t("Web search on") : t("Web search off")}
                    aria-label={webSearch ? t("Web search on") : t("Web search off")}
                    aria-pressed={webSearch}
                    className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      webSearch
                        ? "bg-zinc-900/10 text-zinc-950 dark:bg-[var(--brand-soft)] dark:text-[var(--brand)]"
                        : "text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08]"
                    }`}
                  >
                    <Globe className="h-4 w-4" />
                  </button>
                )}
                </div>
              </details>
              <div className="flex shrink-0 items-center gap-1.5 ml-auto">
                {onEnhancePrompt && input.trim().length >= 3 && !isSending && (
                  <button
                    type="button"
                    disabled={isEnhancingPrompt}
                    onClick={() => { if (guard()) onEnhancePrompt(); }}
                    title="✨ Усилить промпт в 1 клик (Pro)"
                    aria-label="Enhance prompt"
                    className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isEnhancingPrompt ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                  </button>
                )}
                {isLongTextOverLimit(input) && (
                  <button
                    type="button"
                    onClick={() => setHeroLongTextOpen(true)}
                    title={`${t("Full text")} (${countTextLines(input)})`}
                    aria-label={t("Full text")}
                    className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {isSending && onStop ? (
                  <button
                    type="button"
                    onClick={onStop}
                    title={t("Stop generation")}
                    aria-label={t("Stop generation")}
                    className="flex h-8 sm:h-9 px-3 shrink-0 items-center justify-center gap-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold transition-all active:scale-95 cursor-pointer shadow-sm"
                  >
                    <Square className="h-3 w-3 shrink-0" fill="currentColor" />
                    <span>{t("Stop")}</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={attachments.some((a) => a.parsing) || (isAuthed && !input.trim() && !attachments.length)}
                    title={isAuthed ? t("Send") : t("Sign in to send")}
                    aria-label={isAuthed ? t("Send") : t("Sign in to send")}
                    className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>

        <LongTextModal
          isOpen={heroLongTextOpen}
          title={t("Prompt text")}
          subtitle={t("Chat draft")}
          initialText={input}
          onClose={() => setHeroLongTextOpen(false)}
          onSave={(next) => {
            setInput(next);
            toast.success(t("Draft updated"));
          }}
        />

        {(!nativeLayout || showWelcomeCards) && (
        <div className={`apk-native-suggestions relative z-[1] mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-none ${nativeLayout ? "" : "fx-assemble fx-assemble--welcome"}`}>
          {welcomeChips.map((chip, idx) => (
            <button
              key={idx + chip.label}
              type="button"
              onClick={() => submit(t(chip.prompt))}
              className="apk-native-prompt w-full min-w-0 min-h-0 h-12 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/90 hover:bg-zinc-50 dark:bg-[#151518] dark:hover:bg-[#1b1b20] px-3 flex flex-row items-center gap-2.5 transition-colors active:scale-[0.99] group cursor-pointer text-left"
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ${chip.color}`}>
                <chip.icon className="h-4 w-4" strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[12px] leading-tight font-medium text-zinc-800 dark:text-zinc-200">
                  {t(chip.label)}
                </span>
                {chip.hint && (
                  <span className="mt-0.5 block truncate text-[10px] leading-tight text-zinc-500 dark:text-zinc-400">
                    {t(chip.hint)}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        )}
      </motion.div>
    </>
  );
}
const CodeBlock = memo(function CodeBlock({ code, language }: { code: string; language: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
    }
  };
  return (
    <div className="not-prose group relative my-3 w-full max-w-full min-w-0 overflow-hidden rounded-[14px] border border-zinc-200/80 dark:border-white/[0.08] bg-white/85 dark:bg-black/35">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/70 dark:border-white/[0.07] bg-zinc-50/80 dark:bg-white/[0.03] px-3 py-1.5 min-w-0">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 min-w-0 truncate">
          <Code2 className="h-3.5 w-3.5 text-brand shrink-0" />
          <span className="truncate">{language || "code"}</span>
        </div>
        <button
          type="button"
          onClick={copy}
          className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-white/[0.08] hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-brand" />
              {t("Copied")}
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              {t("Copy")}
            </>
          )}
        </button>
      </div>
      <pre className="m-0 w-full max-w-full overflow-x-auto bg-transparent p-3 text-[12px] sm:text-[12.5px] leading-relaxed whitespace-pre font-mono">
        <code className={`language-${language} text-zinc-800 dark:text-zinc-100 whitespace-pre break-normal`}>{code}</code>
      </pre>
    </div>
  );
});

const MermaidBlock = memo(function MermaidBlock({ code }: { code: string }) {
  const t = useT();
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<boolean>(false);
  const uniqueId = useRef(`mermaid-${Math.random().toString(36).slice(2, 9)}`);
  const renderSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    async function renderMermaid() {
      try {
        const isDark = document.documentElement.classList.contains("dark");
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? "dark" : "default",
          securityLevel: "loose",
          fontFamily: "inherit",
        });
        const renderId = `${uniqueId.current}-${++renderSeqRef.current}`;
        const { svg: renderedSvg } = await mermaid.render(renderId, code);
        if (active) {
          setSvg(renderedSvg);
          setError(false);
        }
      } catch {
        if (active) {
          setError(true);
        }
      }
    }
    void renderMermaid();
    return () => {
      active = false;
    };
  }, [code]);

  if (error) {
    return <CodeBlock code={code} language="mermaid" />;
  }

  return (
    <div className="not-prose my-3 w-full max-w-full min-w-0 overflow-x-auto rounded-[14px] border border-zinc-200/80 dark:border-white/[0.08] bg-white/85 dark:bg-black/30 p-3.5">
      <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 border-b border-zinc-200/60 dark:border-white/[0.06] pb-2">
        <Sparkles className="h-3.5 w-3.5 text-brand" />
        <span>{t("Diagram")}</span>
      </div>
      <div
        className="flex justify-center [&_svg]:max-w-full [&_svg]:h-auto text-foreground"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
});

const MARKDOWN_REMARK_PLUGINS = [remarkGfm, remarkMath];
const MARKDOWN_REHYPE_PLUGINS = [rehypeKatex];
const ENGINE_REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_COMPONENTS = {
  table({ children }: any) {
    return (
      <div className="not-prose my-3 w-full max-w-full min-w-0 overflow-x-auto rounded-[14px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/85 dark:bg-black/25">
        <table className="w-full min-w-max border-collapse text-left text-xs sm:text-[13px] tabular-nums">
          {children}
        </table>
      </div>
    );
  },
  thead({ children }: any) {
    return (
      <thead className="border-b border-zinc-200/80 dark:border-white/10 bg-zinc-100/80 dark:bg-white/[0.04] text-zinc-900 dark:text-zinc-100 font-semibold">
        {children}
      </thead>
    );
  },
  tbody({ children }: any) {
    return <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.07]">{children}</tbody>;
  },
  tr({ children }: any) {
    return <tr className="hover:bg-zinc-50/80 dark:hover:bg-white/[0.03] transition-colors">{children}</tr>;
  },
  th({ children }: any) {
    return (
      <th className="px-3 py-2 font-semibold text-zinc-900 dark:text-zinc-100 border-r last:border-r-0 border-zinc-200/70 dark:border-white/[0.07] whitespace-nowrap">
        {children}
      </th>
    );
  },
  td({ children }: any) {
    return (
      <td className="px-3 py-2 text-zinc-800 dark:text-zinc-200 border-r last:border-r-0 border-zinc-200/70 dark:border-white/[0.07] whitespace-pre-wrap leading-relaxed">
        {children}
      </td>
    );
  },
  code({ inline, className, children, ...props }: any) {
    const match = /language-(\w+)/.exec(className || "");
    const lang = match?.[1] ?? "text";
    const raw = String(children ?? "").replace(/\n$/, "");
    if (inline || (!match && !raw.includes("\n"))) {
      return (
        <code
          className="rounded-md bg-zinc-200/60 dark:bg-white/[0.08] px-1.5 py-0.5 text-[0.85em] font-mono text-zinc-900 dark:text-zinc-100"
          {...props}
        >
          {children}
        </code>
      );
    }
    if (lang === "mermaid") {
      return <MermaidBlock code={raw} />;
    }
    return <CodeBlock code={raw} language={lang} />;
  },
  pre({ children }: any) {
    return <>{children}</>;
  },
};

const MemoMarkdown = memo(function MemoMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={MARKDOWN_REMARK_PLUGINS}
      rehypePlugins={MARKDOWN_REHYPE_PLUGINS}
      components={MARKDOWN_COMPONENTS}
    >
      {content}
    </ReactMarkdown>
  );
});

const EngineMarkdown = memo(function EngineMarkdown({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={ENGINE_REMARK_PLUGINS}>{content}</ReactMarkdown>;
});

async function downloadBrowserFile(name: string, source: string | undefined, content?: string): Promise<void> {
  let blob: Blob;
  if (typeof content === "string") {
    blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  } else if (source) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    blob = await response.blob();
  } else {
    throw new Error("File content is unavailable");
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = name || "download";
  anchor.rel = "noopener";
  anchor.style.position = "fixed";
  anchor.style.left = "-10000px";
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  }, 1500);
}

function ArtifactCard({ artifact }: { artifact: Artifact }) {
  const t = useT();
  const extFor = (lang: string) => {
    const map: Record<string, string> = {
      html: "html", css: "css", javascript: "js", js: "js",
      typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
      python: "py", py: "py", json: "json", yaml: "yml", yml: "yml",
      sql: "sql", markdown: "md", md: "md", bash: "sh", sh: "sh",
      text: "txt", txt: "txt",
    };
    return map[lang.toLowerCase()] ?? "txt";
  };
  const slug = artifact.title
    .toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04ff]+/gi, "-")
    .replace(/^-+|-+$/g, "") || "artifact";
  const filename = `${slug}.${extFor(artifact.language)}`;

  const download = async () => {
    try {
      await downloadBrowserFile(filename, undefined, artifact.content || "");
      toast.success(`${t("File downloaded:")} ${filename}`);
    } catch (e: any) {
      toast.error(e?.message || t("Download failed"));
    }
  };

  const saveToLibrary = async () => {
    try {
      const file = new File([artifact.content], filename, { type: "text/plain;charset=utf-8" });
      await addFileToUnifiedLibrary(file, { taskTitle: artifact.title });
      toast.success(`${t("Saved to Library:")} ${artifact.title}`);
    } catch (e: any) {
      toast.error(e?.message || t("Failed to save to Library"));
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="group relative flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3 hover:border-zinc-300 dark:hover:border-white/15 transition-colors"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04]">
          <FileCode className="h-4.5 w-4.5 text-brand" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-zinc-900 dark:text-zinc-100">{artifact.title}</div>
          <div className="truncate text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            {t("Code")} · {artifact.language.toUpperCase()}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void saveToLibrary()}
          title={t("Save to Library")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("Library")}</span>
        </button>
        <button
          type="button"
          onClick={download}
          title={t("Download")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("Download")}</span>
        </button>
      </div>
    </motion.div>
  );
}

function GeneratedImageCard({ image }: { image: GeneratedImage }) {
  const t = useT();
  if (!image?.dataUrl) return null;
  const filename =
    (image.title || "image")
      .toLowerCase()
      .replace(/[^a-z0-9\u0400-\u04ff]+/gi, "-")
      .replace(/^-+|-+$/g, "") || "image";
  const download = () => {
    const a = document.createElement("a");
    a.href = image.dataUrl;
    a.download = `${filename}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/95 dark:bg-[#151518]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200/70 dark:border-white/[0.07] px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04]">
            <ImageIcon className="h-4 w-4 text-brand" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-zinc-900 dark:text-zinc-100" title={image.title}>{image.title}</div>
            <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {t("Image")}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={download}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t("Download")}</span>
        </button>
      </div>
      <div className="p-2">
        <div className="relative overflow-hidden rounded-[12px] bg-zinc-100 dark:bg-black/30">
          <img
            src={image.dataUrl}
            alt={image.title || "Generated image"}
            referrerPolicy="no-referrer"
            className="w-full max-h-[480px] rounded-[12px] object-contain igseek-photo-reveal"
          />
        </div>
        {image.description && (
          <p className="mt-2 px-1 text-[12px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            {image.description}
          </p>
        )}
      </div>
    </motion.div>
  );
}

function WebImageCard({ payload }: { payload: WebImagePayload }) {
  const t = useT();
  const [selectedImg, setSelectedImg] = useState<string | null>(null);

  if (!payload.images || payload.images.length === 0) return null;
  const visibleImages = payload.images.slice(0, 4);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5 min-w-0">
        <div className="text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 min-w-0 truncate">
          <ImageIcon className="h-3.5 w-3.5 text-brand shrink-0" />
          <span className="truncate">{payload.caption || `${t("Images for:")} ${payload.query}`}</span>
        </div>
      </div>
      <div className={`grid gap-2 ${visibleImages.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
        {visibleImages.map((img, i) => (
          <div
            key={i}
            onClick={() => setSelectedImg(img.url)}
            className="group relative cursor-pointer overflow-hidden rounded-[12px] border border-zinc-200/70 dark:border-white/[0.08] bg-zinc-100 dark:bg-black/30 hover:border-brand/50 transition-colors aspect-video"
          >
            <img
              src={img.thumbnail || img.url}
              alt={img.title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              loading="lazy"
              onError={(e) => {
                (e.target as HTMLElement).style.display = "none";
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity p-2 flex flex-col justify-end">
              <span className="text-[11px] text-white font-medium line-clamp-1">{img.title}</span>
              {img.source && <span className="text-[9px] text-white/70 truncate">{img.source}</span>}
            </div>
          </div>
        ))}
      </div>

      {selectedImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setSelectedImg(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl bg-background p-2">
            <button
              type="button"
              onClick={() => setSelectedImg(null)}
              className="absolute top-3 right-3 z-10 rounded-full bg-black/60 p-1.5 text-white hover:bg-black cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <img src={selectedImg} alt="" className="max-h-[85vh] w-auto max-w-full rounded-xl object-contain" />
          </div>
        </div>
      )}
    </motion.div>
  );
}

function useWorkspaceConnected() {
  const [connected, setConnected] = useState<boolean>(() => !!getWorkspaceAccessToken());
  useEffect(() => {
    const sync = () => setConnected(!!getWorkspaceAccessToken());
    window.addEventListener("igseek:workspace-auth-changed", sync);
    return () => window.removeEventListener("igseek:workspace-auth-changed", sync);
  }, []);
  return connected;
}

function CalendarEventCard({
  event,
}: {
  event: CalendarEventPayload & { id?: string; action?: string; eventId?: string; query?: string };
}) {
  const t = useT();
  const lang = useLang();
  const loc = localeFor(lang);
  const isConnected = useWorkspaceConnected();
  const action = event.action || "create";

  const [status, setStatus] = useState<"pending" | "running" | "done" | "cancelled" | "error">("pending");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultLink, setResultLink] = useState<string>("https://calendar.google.com");
  const [listedEvents, setListedEvents] = useState<CalendarEvent[] | null>(null);

  const formatTime = (iso?: string) => {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
    } catch {
      return iso;
    }
  };
  const formatDate = (iso?: string) => {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      return d.toLocaleDateString(loc, { day: "numeric", month: "long" });
    } catch {
      return iso;
    }
  };

  const resolveTargetEventId = async (): Promise<string> => {
    if (event.eventId && !event.eventId.startsWith("local_")) return event.eventId;
    const matches = await listCalendarEvents({
      q: event.summary || event.query || undefined,
      maxResults: 10,
    });
    if (matches[0]?.id) return matches[0].id;
    throw new Error(t("No upcoming events found"));
  };

  const toGoogleCalStamp = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  };

  const buildGoogleCalendarTemplateUrl = () => {
    const startStamp = toGoogleCalStamp(event.start?.dateTime);
    const endStamp = toGoogleCalStamp(
      event.end?.dateTime ||
        (event.start?.dateTime ? new Date(Date.parse(event.start.dateTime) + 3600_000).toISOString() : undefined),
    );
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: event.summary || "Calendar Event",
    });
    if (startStamp && endStamp) params.set("dates", `${startStamp}/${endStamp}`);
    if (event.description) params.set("details", event.description);
    if (event.location) params.set("location", event.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  };

  const directCalendarUrl = buildGoogleCalendarTemplateUrl();

  const scheduleEventPushReminder = (eventIdTag: string) => {
    const startMs = event.start?.dateTime ? Date.parse(event.start.dateTime) : NaN;
    if (!Number.isNaN(startMs) && startMs > Date.now() + 60_000) {
      const leadMins = event.reminderMinutes?.[0] ?? 10;
      const fireMs = Math.max(Date.now() + 5_000, startMs - leadMins * 60_000);
      void triggerOrSchedulePushNotification({
        id: `cal_rem_${eventIdTag}`,
        title: event.summary || t("Calendar reminder"),
        body: `${formatDate(event.start.dateTime)} · ${formatTime(event.start.dateTime)}${event.location ? ` · ${event.location}` : ""}`,
        source: "calendar",
        scheduledAt: new Date(fireMs).toISOString(),
      });
    }
  };

  const handleConfirm = async () => {
    setStatus("running");
    setErrorMsg(null);
    try {
      if (!getWorkspaceAccessToken()) {
        await connectGoogleWorkspace();
      }

      if (action === "list") {
        const items = await listCalendarEvents({
          timeMin: new Date().toISOString(),
          q: event.query || undefined,
          maxResults: 10,
        });
        setListedEvents(items);
        setStatus("done");
        return;
      }

      if (action === "check_free_busy") {
        const timeMin = event.start?.dateTime || new Date().toISOString();
        const timeMax = event.end?.dateTime || new Date(Date.parse(timeMin) + 2 * 3600_000).toISOString();
        const fb = await checkCalendarFreeBusy({ timeMin, timeMax });
        const busyBlocks: Array<{ start: string; end: string }> = fb?.calendars?.primary?.busy || [];
        setListedEvents(
          busyBlocks.map((b, idx) => ({
            id: `busy_${idx}`,
            summary: t("Busy slot"),
            start: { dateTime: b.start },
            end: { dateTime: b.end },
          })),
        );
        setStatus("done");
        toast.success(busyBlocks.length === 0 ? t("Time slot is free") : `${busyBlocks.length} busy slot(s) found`);
        return;
      }

      if (action === "delete") {
        const targetId = await resolveTargetEventId();
        await deleteCalendarEvent(targetId);
        window.dispatchEvent(new CustomEvent("igseek:local-reminders-updated"));
        setStatus("done");
        toast.success(t("Deleted from Google Calendar"));
        return;
      }

      if (action === "update") {
        const targetId = await resolveTargetEventId();
        const updated = await updateCalendarEvent(targetId, {
          summary: event.summary,
          description: event.description,
          location: event.location,
          start: event.start,
          end: event.end,
          reminderMinutes: event.reminderMinutes,
        });
        if (updated.htmlLink) setResultLink(updated.htmlLink);
        window.dispatchEvent(new CustomEvent("igseek:local-reminders-updated"));
        setStatus("done");
        toast.success(t("Saved to Google Calendar"));
        return;
      }

      const created = await createCalendarEvent(event);
      if (created.htmlLink) setResultLink(created.htmlLink);
      window.dispatchEvent(new CustomEvent("igseek:local-reminders-updated"));
      scheduleEventPushReminder(String(created.id || Date.now()));
      setStatus("done");
      toast.success(t("Saved to Google Calendar"));
    } catch (err: any) {
      if (action === "create" || action === "update") {
        const saved = saveLocalReminder({
          summary: event.summary || t("Reminder"),
          description: event.description,
          location: event.location,
          start: event.start,
          end: event.end,
        });
        scheduleEventPushReminder(String(saved.id || Date.now()));
        setResultLink(directCalendarUrl);
        setStatus("done");
        toast.success(
          lang === "ru"
            ? "Сохранено в календарь IGseek. Нажмите «Open Calendar», чтобы добавить в Google Calendar."
            : "Saved to IGseek Calendar. Click Open Calendar to add directly in Google Calendar.",
        );
        return;
      }
      const message = err?.message || t("Error saving event");
      setErrorMsg(message);
      setStatus("error");
      toast.error(message);
    }
  };

  const primaryLabel =
    action === "list"
      ? isConnected
        ? t("Load Calendar Events")
        : t("Connect Google & Load Events")
      : action === "check_free_busy"
        ? isConnected
          ? t("Check Availability")
          : t("Connect Google & Check Availability")
        : action === "delete"
          ? t("Confirm & Delete Event")
          : action === "update"
            ? t("Confirm & Update Event")
            : isConnected
              ? t("Confirm & Add to Calendar")
              : t("Connect Google & Add to Calendar");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/12 text-brand">
            <CalendarIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm text-zinc-900 dark:text-zinc-100 truncate">
              {event.summary || t("Reminder")}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              {action !== "list" && event.start?.dateTime && (
                <span>
                  {formatDate(event.start.dateTime)} · {formatTime(event.start.dateTime)}
                  {event.end?.dateTime ? ` – ${formatTime(event.end.dateTime)}` : ""}
                </span>
              )}
              {status === "done" && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {action === "delete" ? t("Deleted from Google Calendar") : t("Saved to Google Calendar")}
                </span>
              )}
              {status === "pending" && (
                <span className="text-amber-600 dark:text-amber-400">{t("Awaiting confirmation")}</span>
              )}
              {status === "cancelled" && (
                <span className="text-zinc-400">{t("Cancelled")}</span>
              )}
            </div>
          </div>
        </div>
        {status === "done" && (
          <a
            href={resultLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors shrink-0"
          >
            <span>{t("Open Calendar")}</span>
            <ArrowUpRight className="h-3 w-3" />
          </a>
        )}
      </div>

      {event.description && (
        <p className="mt-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-white/[0.03] px-2.5 py-2 rounded-xl break-words">
          {event.description}
        </p>
      )}
      {event.location && (
        <div className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
          {event.location}
        </div>
      )}

      {listedEvents && (
        <div className="mt-2.5 space-y-1.5 rounded-xl bg-zinc-50 dark:bg-white/[0.03] p-2.5">
          {listedEvents.length === 0 ? (
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{t("No upcoming events found")}</div>
          ) : (
            listedEvents.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">{item.summary}</span>
                <span className="text-zinc-500 dark:text-zinc-400 shrink-0 tabular-nums">
                  {formatDate(item.start?.dateTime || item.start?.date)} {formatTime(item.start?.dateTime)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 break-words">
          {errorMsg}
        </div>
      )}

      {(status === "pending" || status === "error" || status === "running") && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={status === "running"}
            onClick={handleConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-60 ${
              action === "delete"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-brand hover:opacity-90"
            }`}
          >
            {status === "running" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>
              {status === "running"
                ? t("Executing...")
                : status === "error"
                  ? t("Retry")
                  : primaryLabel}
            </span>
          </button>
          {action !== "delete" && action !== "list" && action !== "check_free_busy" && (
            <a
              href={directCalendarUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
            >
              <span>{t("Open Calendar")}</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
          {status !== "running" && (
            <button
              type="button"
              onClick={() => {
                setStatus("cancelled");
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>{t("Cancel")}</span>
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

function TaskEventCard({
  task,
}: {
  task: { id?: string; action: string; title: string; notes?: string; due?: string; taskId?: string; taskListId?: string };
}) {
  const t = useT();
  const lang = useLang();
  const isConnected = useWorkspaceConnected();
  const action = task.action || "create";
  const listId = task.taskListId || "@default";

  const [status, setStatus] = useState<"pending" | "running" | "done" | "cancelled" | "error">("pending");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [listedTasks, setListedTasks] = useState<GoogleTask[] | null>(null);

  const resolveTargetTaskId = async (): Promise<string> => {
    if (task.taskId && !String(task.taskId).startsWith("local_")) return task.taskId;
    const all = await listGoogleTasks(listId, true);
    const needle = (task.title || "").trim().toLowerCase();
    const match = all.find((item) => item.title.trim().toLowerCase().includes(needle));
    if (match?.id) return match.id;
    throw new Error(t("No tasks found"));
  };

  const handleConfirm = async () => {
    setStatus("running");
    setErrorMsg(null);
    try {
      if (!getWorkspaceAccessToken()) {
        await connectGoogleWorkspace();
      }

      if (action === "list") {
        const items = await listGoogleTasks(listId, false);
        setListedTasks(items.slice(0, 15));
        setStatus("done");
        return;
      }

      if (action === "delete") {
        const targetId = await resolveTargetTaskId();
        await deleteGoogleTask(targetId, listId);
        setStatus("done");
        toast.success(t("Deleted from Google Tasks"));
        return;
      }

      if (action === "complete") {
        const targetId = await resolveTargetTaskId();
        await updateGoogleTask(targetId, { status: "completed" }, listId);
        setStatus("done");
        toast.success(t("Task updated in Google Tasks"));
        return;
      }

      if (action === "update") {
        const targetId = await resolveTargetTaskId();
        await updateGoogleTask(
          targetId,
          { title: task.title, notes: task.notes, due: task.due },
          listId,
        );
        setStatus("done");
        toast.success(t("Task updated in Google Tasks"));
        return;
      }

      const createdTask = await createGoogleTask(
        { title: task.title, notes: task.notes, due: task.due, taskListId: listId },
        listId,
      );
      window.dispatchEvent(new CustomEvent("igseek:local-tasks-updated"));
      if (task.due) {
        const dueMs = Date.parse(task.due);
        if (!Number.isNaN(dueMs) && dueMs > Date.now() + 60_000) {
          void triggerOrSchedulePushNotification({
            id: `task_rem_${createdTask.id || Date.now()}`,
            title: `Task due: ${task.title}`,
            body: task.notes?.slice(0, 140) || "Scheduled Google Task reminder",
            source: "tasks",
            scheduledAt: new Date(dueMs).toISOString(),
          });
        }
      }
      setStatus("done");
      toast.success(t("Saved to Google Tasks"));
    } catch (err: any) {
      if (action === "create" || action === "update") {
        const localSaved = saveLocalTask({
          title: task.title || t("Task"),
          notes: task.notes,
          due: task.due,
          status: "needsAction",
          taskListId: listId,
        });
        if (task.due) {
          const dueMs = Date.parse(task.due);
          if (!Number.isNaN(dueMs) && dueMs > Date.now() + 60_000) {
            void triggerOrSchedulePushNotification({
              id: `task_rem_${localSaved.id || Date.now()}`,
              title: `Task due: ${task.title}`,
              body: task.notes?.slice(0, 140) || "Scheduled task reminder",
              source: "tasks",
              scheduledAt: new Date(dueMs).toISOString(),
            });
          }
        }
        setStatus("done");
        toast.success(
          lang === "ru"
            ? "Задача сохранена в IGseek Tasks с напоминанием."
            : "Task saved to IGseek Tasks with reminder.",
        );
        return;
      }
      const message = err?.message || t("Failed to create task");
      setErrorMsg(message);
      setStatus("error");
      toast.error(message);
    }
  };

  const primaryLabel =
    action === "list"
      ? isConnected
        ? t("Load Google Tasks")
        : t("Connect Google & Load Tasks")
      : action === "delete"
        ? t("Confirm & Delete Task")
        : action === "complete"
          ? t("Confirm & Complete Task")
          : action === "update"
            ? t("Confirm & Update Task")
            : isConnected
              ? t("Confirm & Add to Google Tasks")
              : t("Connect Google & Add Task");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/12 text-brand">
            <CheckSquareIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm text-zinc-900 dark:text-zinc-100 truncate">
              {task.title || t("Task")}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              {task.due && (
                <span>
                  {t("Due:")} {new Date(task.due).toLocaleDateString(localeFor(lang), { day: "numeric", month: "long" })}
                </span>
              )}
              {status === "done" && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {action === "delete"
                    ? t("Deleted from Google Tasks")
                    : action === "complete" || action === "update"
                      ? t("Task updated in Google Tasks")
                      : t("Saved to Google Tasks")}
                </span>
              )}
              {status === "pending" && (
                <span className="text-amber-600 dark:text-amber-400">{t("Awaiting confirmation")}</span>
              )}
              {status === "cancelled" && (
                <span className="text-zinc-400">{t("Cancelled")}</span>
              )}
            </div>
          </div>
        </div>
        {status === "done" && (
          <a
            href="https://tasks.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors shrink-0"
          >
            <span>{t("Open Tasks")}</span>
            <ArrowUpRight className="h-3 w-3" />
          </a>
        )}
      </div>

      {task.notes && (
        <p className="mt-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-white/[0.03] px-2.5 py-2 rounded-xl break-words">
          {task.notes}
        </p>
      )}

      {listedTasks && (
        <div className="mt-2.5 space-y-1.5 rounded-xl bg-zinc-50 dark:bg-white/[0.03] p-2.5">
          {listedTasks.length === 0 ? (
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{t("No tasks found")}</div>
          ) : (
            listedTasks.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">{item.title}</span>
                {item.due && (
                  <span className="text-zinc-500 dark:text-zinc-400 shrink-0 tabular-nums">
                    {new Date(item.due).toLocaleDateString(localeFor(lang), { day: "numeric", month: "short" })}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 break-words">
          {errorMsg}
        </div>
      )}

      {(status === "pending" || status === "error" || status === "running") && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={status === "running"}
            onClick={handleConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-60 ${
              action === "delete"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-brand hover:opacity-90"
            }`}
          >
            {status === "running" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>
              {status === "running"
                ? t("Executing...")
                : status === "error"
                  ? t("Retry")
                  : primaryLabel}
            </span>
          </button>
          {status !== "running" && (
            <button
              type="button"
              onClick={() => {
                setStatus("cancelled");
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>{t("Cancel")}</span>
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

function GmailEventCard({
  email,
}: {
  email: {
    id?: string;
    action: string;
    to?: string;
    subject?: string;
    body?: string;
    messageId?: string;
    query?: string;
    attachments?: Array<{ filename: string; mimeType?: string; dataUrl?: string }>;
  };
}) {
  const t = useT();
  const isConnected = useWorkspaceConnected();
  const action = email.action || (email.to ? "send" : "list");

  const [status, setStatus] = useState<"pending" | "running" | "done" | "cancelled" | "error">(
    action === "draft" ? "done" : "pending",
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [listedEmails, setListedEmails] = useState<GmailMessageSummary[] | null>(null);

  const buildGmailComposeUrl = () => {
    const params = new URLSearchParams({ view: "cm", fs: "1" });
    if (email.to) params.set("to", email.to);
    if (email.subject) params.set("su", email.subject);
    if (email.body) params.set("body", email.body);
    return `https://mail.google.com/mail/?${params.toString()}`;
  };
  const directGmailUrl = buildGmailComposeUrl();

  const handleConfirm = async () => {
    setStatus("running");
    setErrorMsg(null);
    try {
      if (!getWorkspaceAccessToken()) {
        await connectGoogleWorkspace();
      }

      if (action === "read" && email.messageId) {
        const fullMsg = await getGmailMessage(email.messageId);
        setListedEmails([fullMsg]);
        setStatus("done");
        return;
      }

      if (action === "list" || action === "search" || action === "read") {
        const items = await listGmailMessages({
          q: email.query || undefined,
          maxResults: 8,
        });
        setListedEmails(items);
        setStatus("done");
        return;
      }

      if ((action === "trash" || action === "delete") && email.messageId) {
        await trashGmailMessage(email.messageId);
        setStatus("done");
        toast.success(t("Moved to Trash in Gmail"));
        return;
      }

      if (!email.to) {
        throw new Error("Recipient email address (to) is required.");
      }

      await sendGmailMessage({
        to: email.to,
        subject: email.subject || "No Subject",
        body: email.body || "",
        attachments: email.attachments,
      });
      setStatus("done");
      toast.success(
        email.attachments?.length
          ? `${t("Sent via Gmail")} (${t("Attached files:")} ${email.attachments.length})`
          : t("Sent via Gmail"),
      );
    } catch (err: any) {
      if (action === "send" || action === "draft" || email.to) {
        saveLocalEmail({
          to: email.to || "",
          from: t("You (Local)"),
          subject: email.subject || "Draft",
          body: email.body || "",
          snippet: (email.body || "").slice(0, 120),
          labelIds: ["DRAFT"],
        });
      }
      const message = err?.message || t("Failed to send email");
      setErrorMsg(message);
      setStatus("error");
      toast.error(message);
    }
  };

  const primaryLabel =
    action === "list" || action === "search" || action === "read"
      ? isConnected
        ? t("Load Gmail Messages")
        : t("Connect Google & Load Mail")
      : action === "trash" || action === "delete"
        ? t("Confirm & Move to Trash")
        : isConnected
          ? t("Confirm & Send Email")
          : t("Connect Google & Send Email");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
            <MailIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm text-zinc-900 dark:text-zinc-100 truncate">
              {email.subject || t("Gmail message")}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {email.to && <span className="truncate max-w-full">{t("To:")} {email.to}</span>}
              {status === "done" && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {action === "draft"
                    ? t("Saved as local draft")
                    : action === "trash" || action === "delete"
                      ? t("Moved to Trash in Gmail")
                      : action === "list" || action === "search" || action === "read"
                        ? t("Gmail connected")
                        : t("Sent via Gmail")}
                </span>
              )}
              {status === "pending" && (
                <span className="text-amber-600 dark:text-amber-400">
                  {isConnected ? t("Awaiting confirmation") : t("Sign-in required")}
                </span>
              )}
              {status === "cancelled" && (
                <span className="text-zinc-400">{t("Cancelled")}</span>
              )}
            </div>
          </div>
        </div>
        {status === "done" && (
          <a
            href="https://mail.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors shrink-0"
          >
            <span>{t("Open Gmail")}</span>
            <ArrowUpRight className="h-3 w-3" />
          </a>
        )}
      </div>

      {email.attachments && email.attachments.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {email.attachments.map((att, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-white/[0.06] px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300"
            >
              <Paperclip className="h-3 w-3" />
              <span className="truncate max-w-[180px]">{att.filename}</span>
            </span>
          ))}
        </div>
      )}

      {email.body && (
        <p className="mt-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-white/[0.03] px-2.5 py-2 rounded-xl whitespace-pre-wrap break-words">
          {email.body}
        </p>
      )}

      {listedEmails && (
        <div className="mt-2.5 space-y-2 rounded-xl bg-zinc-50 dark:bg-white/[0.03] p-2.5">
          {listedEmails.length === 0 ? (
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{t("No emails found")}</div>
          ) : (
            listedEmails.map((msg) => (
              <div key={msg.id} className="border-b border-zinc-200/60 dark:border-white/[0.06] last:border-0 pb-1.5 last:pb-0">
                <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">{msg.subject}</div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{msg.from}</div>
                {msg.snippet && (
                  <div className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2 mt-0.5">{msg.snippet}</div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 break-words">
          {errorMsg}
        </div>
      )}

      {(status === "pending" || status === "error" || status === "running") && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={status === "running"}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            {status === "running" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>
              {status === "running"
                ? t("Executing...")
                : status === "error"
                  ? t("Retry")
                  : primaryLabel}
            </span>
          </button>
          {(action === "send" || action === "draft" || Boolean(email.to)) && (
            <a
              href={directGmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
            >
              <span>{t("Open Gmail")}</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
          {status !== "running" && (
            <button
              type="button"
              onClick={() => {
                setStatus("cancelled");
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>{t("Cancel")}</span>
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

function NotificationEventCard({ notification }: { notification: PushNotificationPayload }) {
  const t = useT();
  const lang = useLang();
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(() => getNotificationPermission());
  const [resent, setResent] = useState(false);

  const sourceLabel =
    notification.source === "calendar"
      ? "Google Calendar"
      : notification.source === "tasks"
        ? "Google Tasks"
        : notification.source === "gmail"
          ? "Gmail"
          : "IGseek Push";

  const scheduleText = useMemo(() => {
    if (notification.scheduledAt) {
      const d = new Date(notification.scheduledAt);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString(localeFor(lang), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
      }
    }
    if (notification.delaySeconds && notification.delaySeconds > 0) {
      const mins = Math.round(notification.delaySeconds / 60);
      return mins >= 1 ? `in ${mins} min` : `in ${notification.delaySeconds}s`;
    }
    return t("Sent now");
  }, [notification.scheduledAt, notification.delaySeconds, lang, t]);

  const handleEnableOrResend = async () => {
    if (perm !== "granted" && isPushNotificationSupported()) {
      const next = await requestPushNotificationPermission();
      setPerm(next);
    }
    await triggerOrSchedulePushNotification({
      ...notification,
      delaySeconds: 0,
      scheduledAt: undefined,
    });
    setResent(true);
    setTimeout(() => setResent(false), 2500);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/12 text-brand">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm text-zinc-900 dark:text-zinc-100 truncate">
              {notification.title}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2">
              <span>{sourceLabel}</span>
              <span>·</span>
              <span className="tabular-nums">{scheduleText}</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleEnableOrResend()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer shrink-0"
        >
          <Bell className="h-3 w-3" />
          <span>
            {perm !== "granted" && isPushNotificationSupported()
              ? t("Enable Push")
              : resent
                ? t("Sent")
                : t("Send again")}
          </span>
        </button>
      </div>
      {notification.body && (
        <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-white/[0.03] px-2.5 py-2 rounded-xl break-words">
          {notification.body}
        </p>
      )}
    </motion.div>
  );
}

function RefusalEventCard({
  refusal,
}: {
  refusal: { action: string; reason: string; alternative: string };
}) {
  const t = useT();
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-amber-500/25 bg-amber-500/[0.05] dark:bg-amber-500/[0.08] p-3.5"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
            {t("Capability limit")} · {t("Not supported")}
          </div>
          <div className="text-xs text-zinc-900 dark:text-zinc-100 font-medium break-words">
            {t("Unsupported action:")} {refusal.action}
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed break-words">
            {refusal.reason}
          </p>
          {refusal.alternative && (
            <div className="text-xs text-zinc-700 dark:text-zinc-300 bg-white/70 dark:bg-black/25 px-2.5 py-2 rounded-xl mt-1.5 border border-zinc-200/70 dark:border-white/[0.07] break-words">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">{t("Alternative:")}</span> {refusal.alternative}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function TabTransitionCard({
  transition,
  onNavigate,
}: {
  transition: {
    targetTab: "engine" | "flow" | "library" | "saved";
    title: string;
    reason: string;
    suggestedPrompt?: string;
  };
  onNavigate: (tab: TabId, prompt?: string) => void;
}) {
  const t = useT();
  const meta = {
    engine: {
      name: t("Engine"),
      desc: t("Full-stack development workspace, files, and live preview"),
      icon: Code2,
      badge: t("IDE & Build"),
      cardClass: "border-sky-500/25 bg-sky-500/[0.04] dark:bg-sky-500/[0.07]",
      iconBg: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
      buttonBg: "bg-sky-600 hover:bg-sky-500 text-white",
    },
    flow: {
      name: t("Flow"),
      desc: t("GitHub integration, autonomous agent, and terminal"),
      icon: Workflow,
      badge: t("Agent & GitHub"),
      cardClass: "border-indigo-500/25 bg-indigo-500/[0.04] dark:bg-indigo-500/[0.07]",
      iconBg: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
      buttonBg: "bg-indigo-600 hover:bg-indigo-500 text-white",
    },
    library: {
      name: t("Library"),
      desc: t("Storage for files, documents, and attachments"),
      icon: Library,
      badge: t("Library"),
      cardClass: "border-emerald-500/25 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07]",
      iconBg: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
      buttonBg: "bg-emerald-600 hover:bg-emerald-500 text-white",
    },
    saved: {
      name: t("Saved"),
      desc: t("Bookmarks and saved messages"),
      icon: Bookmark,
      badge: t("Archive"),
      cardClass: "border-amber-500/25 bg-amber-500/[0.04] dark:bg-amber-500/[0.07]",
      iconBg: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
      buttonBg: "bg-amber-600 hover:bg-amber-500 text-white",
    },
  }[transition.targetTab] || {
    name: transition.targetTab,
    desc: t("Specialized platform section"),
    icon: ExternalLink,
    badge: t("Section"),
    cardClass: "border-zinc-200/80 dark:border-white/10 bg-white/90 dark:bg-[#151518]",
    iconBg: "bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200",
    buttonBg: "bg-zinc-900 hover:bg-zinc-800 dark:bg-[var(--brand)] text-white",
  };

  const Icon = meta.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className={`w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border ${meta.cardClass} p-3.5`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.iconBg}`}>
          <Icon className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-[13px] tracking-tight text-zinc-900 dark:text-zinc-100 break-words">
              {transition.title}
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              · {meta.badge}
            </span>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed break-words">
            {transition.reason}
          </p>
          <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {t("Recommended section:")} <strong className="text-zinc-900 dark:text-zinc-100 font-medium">{meta.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate(transition.targetTab, transition.suggestedPrompt)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors active:scale-95 ${meta.buttonBg}`}
            >
              <span>{t("Open")} {meta.name}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function ImageGenerationPlaceholder({ title, prompt }: { title: string; prompt?: string }) {
  const t = useT();
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  const stageIndex = elapsedSec < 2.6 ? 0 : elapsedSec < 6.2 ? 1 : elapsedSec < 11.5 ? 2 : 3;
  const stageLabels = [
    t("Composing scene"),
    t("Shaping light & color"),
    t("Refining fine details"),
    t("Finalizing photo"),
  ];
  const activeStage = stageLabels[stageIndex];
  const progress = Math.min(0.94, 0.1 + 0.84 * (1 - Math.exp(-elapsedSec / 7.5)));
  const cleanPrompt = prompt?.trim() || "";

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/85 dark:border-white/[0.09] bg-white/95 dark:bg-[#141418]"
    >
      {/* Clean studio header */}
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200/70 dark:border-white/[0.07] px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04]">
            <ImageIcon className="h-4 w-4 text-brand" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-zinc-900 dark:text-zinc-100" title={title}>
              {title}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>IGseek Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{elapsedSec.toFixed(1)}s</span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
          <span className="whitespace-nowrap">{t("Generating image")}…</span>
        </div>
      </div>

      {/* Latent Diffusion / Optical Darkroom Canvas */}
      <div className="p-2">
        <div className="relative flex h-64 sm:h-72 w-full flex-col items-center justify-center overflow-hidden rounded-[12px] bg-zinc-100 dark:bg-[#0c0c10] border border-zinc-200/60 dark:border-white/[0.06]">
          {/* Living pigment wash layers (GPU transform + opacity only) */}
          <div
            className="pointer-events-none absolute -top-12 -left-10 h-56 w-56 rounded-full blur-3xl bg-amber-400/20 dark:bg-rose-500/22"
            style={{ animation: "igseek-photo-drift-a 7.2s ease-in-out infinite" }}
          />
          <div
            className="pointer-events-none absolute -bottom-14 -right-10 h-60 w-60 rounded-full blur-3xl bg-sky-400/20 dark:bg-amber-500/18"
            style={{ animation: "igseek-photo-drift-b 8.4s ease-in-out infinite" }}
          />
          <div
            className="pointer-events-none absolute top-1/3 left-1/3 h-48 w-48 rounded-full blur-3xl bg-zinc-400/20 dark:bg-red-500/18"
            style={{ animation: "igseek-photo-drift-c 6.4s ease-in-out infinite" }}
          />

          {/* Subtle architectural composition grid */}
          <div className="pointer-events-none absolute inset-0 igseek-photo-grid opacity-80" />

          {/* Sweeping optical developing light band */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-28"
            style={{ animation: "igseek-photo-scan 3.2s cubic-bezier(0.4, 0, 0.2, 1) infinite" }}
          >
            <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-zinc-900/35 dark:via-white/45 to-transparent" />
            <div className="h-full w-full bg-gradient-to-b from-zinc-900/[0.06] dark:from-white/[0.09] via-zinc-900/[0.02] dark:via-white/[0.03] to-transparent" />
          </div>

          {/* Optical viewfinder corner registration marks */}
          <span aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 h-3.5 w-3.5 border-t-[1.5px] border-l-[1.5px] border-zinc-400/70 dark:border-white/30 rounded-tl-[2px]" />
          <span aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3.5 h-3.5 w-3.5 border-t-[1.5px] border-r-[1.5px] border-zinc-400/70 dark:border-white/30 rounded-tr-[2px]" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-12 left-3.5 h-3.5 w-3.5 border-b-[1.5px] border-l-[1.5px] border-zinc-400/70 dark:border-white/30 rounded-bl-[2px]" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-12 right-3.5 h-3.5 w-3.5 border-b-[1.5px] border-r-[1.5px] border-zinc-400/70 dark:border-white/30 rounded-br-[2px]" />

          {/* Central optical aperture focus reticle */}
          <div className="relative z-10 flex flex-col items-center justify-center -mt-4">
            <div className="relative flex h-20 w-20 items-center justify-center">
              <svg
                viewBox="0 0 80 80"
                className="absolute inset-0 h-full w-full text-zinc-900/25 dark:text-white/25"
                style={{ animation: "igseek-photo-aperture 9s linear infinite" }}
                aria-hidden="true"
              >
                <circle
                  cx="40"
                  cy="40"
                  r="35"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeDasharray="10 7"
                  strokeLinecap="round"
                />
              </svg>
              <svg
                viewBox="0 0 80 80"
                className="absolute inset-0 h-full w-full text-brand/60"
                style={{ animation: "igseek-photo-aperture 14s linear infinite reverse" }}
                aria-hidden="true"
              >
                <circle
                  cx="40"
                  cy="40"
                  r="27"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="24 58"
                  strokeLinecap="round"
                />
              </svg>
              <motion.div
                animate={{ scale: [0.96, 1.03, 0.96] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200/90 dark:border-white/15 bg-white/85 dark:bg-[#18181e]/90 backdrop-blur-md shadow-sm"
              >
                <ImageIcon className="h-5 w-5 text-brand" />
              </motion.div>
            </div>
          </div>

          {/* Bottom stage caption + prompt preview + hairline progress ribbon */}
          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-white/90 via-white/65 to-transparent dark:from-[#0c0c10]/95 dark:via-[#0c0c10]/70 dark:to-transparent px-3.5 pt-5 pb-3">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <AnimatePresence mode="wait">
                <motion.span
                  key={stageIndex}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22 }}
                  className="font-medium text-zinc-800 dark:text-zinc-200"
                >
                  {activeStage}…
                </motion.span>
              </AnimatePresence>
              <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                {Math.round(progress * 100)}%
              </span>
            </div>
            {cleanPrompt && cleanPrompt.toLowerCase() !== title.trim().toLowerCase() && (
              <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {cleanPrompt}
              </p>
            )}
          </div>

          {/* Bottom-edge compositor-only asymptotic progress ribbon */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2.5px] bg-zinc-200/80 dark:bg-white/[0.08]">
            <div
              className="h-full w-full origin-left bg-brand transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${progress})` }}
            />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function splitUserContent(
  content: string,
): Array<
  | { type: "text"; text: string }
  | { type: "image"; url: string; name?: string }
  | { type: "file"; name: string; size?: string; mimeType?: string }
> {
  const re = /<!--IGFILE:([^>]+)-->[\s\S]*?<!--\/IGFILE-->|!\[([^\]]*)\]\((data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+)\)/g;
  const parts: Array<
    | { type: "text"; text: string }
    | { type: "image"; url: string; name?: string }
    | { type: "file"; name: string; size?: string; mimeType?: string }
  > = [];
  const cleanText = (raw: string) =>
    raw
      .split("\n")
      .filter((line) => !line.trim().startsWith("[Image]"))
      .join("\n")
      .trim();
  const pushText = (raw: string) => {
    const text = cleanText(raw);
    if (text) parts.push({ type: "text", text });
  };
  let last = 0;
  for (const match of content.matchAll(re)) {
    pushText(content.slice(last, match.index));
    if (match[1]) {
      try {
        const meta = JSON.parse(decodeURIComponent(match[1])) as {
          name?: string;
          size?: string;
          mimeType?: string;
        };
        parts.push({
          type: "file",
          name: meta.name || "file",
          size: meta.size,
          mimeType: meta.mimeType,
        });
      } catch {
        parts.push({ type: "file", name: "file" });
      }
    } else if (match[3]) {
      parts.push({ type: "image", url: match[3], name: match[2] || undefined });
    }
    last = (match.index ?? 0) + match[0].length;
  }
  pushText(content.slice(last));
  return parts;
}

function mergeUserTextWithAttachments(originalContent: string, nextVisibleText: string): string {
  const attachmentMatches = originalContent.match(
    /<!--IGFILE:[^>]+-->[\s\S]*?<!--\/IGFILE-->|!\[[^\]]*\]\(data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+\)/g,
  );
  const cleanNext = nextVisibleText.trim();
  if (!attachmentMatches?.length) return cleanNext;
  const prefix = attachmentMatches.join("\n");
  return cleanNext ? `${prefix}\n\n${cleanNext}` : prefix;
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

const MODEL_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp"]);

async function normalizeImageForModel(dataUrl: string): Promise<string> {
  const mime = (dataUrl.slice(5).split(";")[0] || "").toLowerCase();
  if (MODEL_IMAGE_MIME.has(mime)) return dataUrl;
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("decode failed"));
      img.src = dataUrl;
    });
    const w = img.naturalWidth || 512;
    const h = img.naturalHeight || 512;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    const png = canvas.toDataURL("image/png");
    return png.length > 10 ? png : dataUrl;
  } catch {
    return dataUrl;
  }
}

function chatTitleFrom(text: string): string {
  const withoutAttachments = stripAttachmentsForLineCount(text).replace(/\s+/g, " ").trim();
  if (withoutAttachments) return withoutAttachments.slice(0, 60);
  const fileMatch = text.match(/<!--IGFILE:([^>]+)-->/);
  if (fileMatch?.[1]) {
    try {
      const meta = JSON.parse(decodeURIComponent(fileMatch[1])) as { name?: string };
      if (meta.name) return `[Attachment] ${meta.name}`.slice(0, 60);
    } catch {}
  }
  const alt = text.match(/!\[([^\]]*)\]/)?.[1]?.trim();
  if (alt) return alt.slice(0, 60);
  return `[Image] ${makeT(readStoredLang())("Image")}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.className = "fixed -left-[9999px] top-0 opacity-0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

let activeTtsMessageId: string | null = null;
const ttsListeners = new Set<(id: string | null) => void>();
function notifyTtsListeners(id: string | null) {
  activeTtsMessageId = id;
  ttsListeners.forEach((fn) => fn(id));
}
function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4500);
}
function toggleSpeechForMessage(msgId: string, rawText: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    toast.error("Озвучка не поддерживается в этом браузере");
    return;
  }
  const synth = window.speechSynthesis;
  if (activeTtsMessageId === msgId) {
    synth.cancel();
    notifyTtsListeners(null);
    return;
  }
  synth.cancel();
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) return;
  const utter = new SpeechSynthesisUtterance(cleaned);
  utter.lang = /[а-яё]/i.test(cleaned) ? "ru-RU" : "en-US";
  utter.rate = 1.04;
  utter.onend = () => {
    if (activeTtsMessageId === msgId) notifyTtsListeners(null);
  };
  utter.onerror = () => {
    if (activeTtsMessageId === msgId) notifyTtsListeners(null);
  };
  notifyTtsListeners(msgId);
  synth.speak(utter);
}

const MessageBubble = memo(function MessageBubble({
  message,
  isStreamingLast,
  isPro = false,
  onOpenSubscription,
  onEdit,
  onUpdateText,
  onDelete,
  onRegenerate,
  onSelectVariant,
  disableRegenerate = false,
}: {
  message: ChatMessage;
  isStreamingLast: boolean;
  isPro?: boolean;
  onOpenSubscription?: () => void;
  onEdit?: (id: string, text: string) => void;
  onUpdateText?: (id: string, text: string) => void;
  onDelete?: (id: string) => void;
  onRegenerate?: (id: string) => void;
  onSelectVariant?: (id: string, variantIdx: number) => void;
  disableRegenerate?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const isRu = lang === "ru";
  const [showReasoning, setShowReasoning] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [longTextOpen, setLongTextOpen] = useState(false);
  const [variantPickerOpen, setVariantPickerOpen] = useState(false);
  const [copiedInline, setCopiedInline] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(() => activeTtsMessageId === message.id);
  useEffect(() => {
    const listener = (id: string | null) => setIsSpeaking(id === message.id);
    ttsListeners.add(listener);
    return () => {
      ttsListeners.delete(listener);
    };
  }, [message.id]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    mode: "above" | "below" | "floating";
    anchorTop: number;
    anchorLeft: number;
    anchorRight: number;
  }>({ mode: "above", anchorTop: 0, anchorLeft: 12, anchorRight: 12 });
  const [isHolding, setIsHolding] = useState(false);
  const bubbleWrapRef = useRef<HTMLDivElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<number | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const pointerDownActiveRef = useRef(false);
  const backdropArmedRef = useRef(false);
  const suppressContextMenuUntilRef = useRef(0);
  const regenHoldTimerRef = useRef<number | null>(null);
  const regenLongPressedRef = useRef(false);
  const onEditRef = useRef(onEdit);
  const onUpdateTextRef = useRef(onUpdateText);
  const onDeleteRef = useRef(onDelete);
  const onRegenerateRef = useRef(onRegenerate);
  const onSelectVariantRef = useRef(onSelectVariant);
  onEditRef.current = onEdit;
  onUpdateTextRef.current = onUpdateText;
  onDeleteRef.current = onDelete;
  onRegenerateRef.current = onRegenerate;
  onSelectVariantRef.current = onSelectVariant;

  const variants = message.variants ?? [];
  const activeVariantIdx =
    typeof message.activeVariantIndex === "number" && message.activeVariantIndex >= 0 && message.activeVariantIndex < variants.length
      ? message.activeVariantIndex
      : Math.max(0, variants.length - 1);

  const openVariantHistory = () => {
    setMenuOpen(false);
    if (!isPro) {
      toast.info(isRu ? "Возврат к прошлым вариантам при зажатии доступен в IGseek Pro" : "Long-press reply history is available in IGseek Pro");
      onOpenSubscription?.();
      return;
    }
    if (variants.length <= 1) {
      toast.info(
        isRu
          ? "Пока 1 вариант — нажмите «Ещё раз», затем зажмите кнопку для выбора прошлых"
          : "Only 1 version so far — click Retry, then hold it to switch versions",
      );
      return;
    }
    setVariantPickerOpen(true);
  };

  const isUser = message.role === "user";
  const displayTextForCount = isUser ? stripAttachmentsForLineCount(message.content) : message.content;
  const [draft, setDraft] = useState(displayTextForCount);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const syncEditHeight = useAutoResizeTextarea(editTextareaRef, draft, {
    maxViewportFraction: null,
    deps: [isEditing],
  });
  const showLongTextBtn = !isStreamingLast && isLongTextOverLimit(displayTextForCount);

  const copyableText = isUser
    ? displayTextForCount || message.content
    : message.content ||
      message.artifacts?.map((a) => a.content).filter(Boolean).join("\n\n") ||
      "";

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;
    setIsHolding(false);
  };

  const scheduleBackdropArm = (delayMs: number) => {
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    backdropArmedRef.current = false;
    armTimerRef.current = window.setTimeout(() => {
      armTimerRef.current = null;
      backdropArmedRef.current = true;
    }, delayMs);
  };

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (armTimerRef.current !== null) window.clearTimeout(armTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onGlobalRelease = () => {
      if (holdTimerRef.current !== null) {
        clearHoldTimer();
      }
      if (pointerDownActiveRef.current) {
        pointerDownActiveRef.current = false;
        if (menuOpen) {
          scheduleBackdropArm(240);
        }
      }
    };
    window.addEventListener("pointerup", onGlobalRelease, true);
    window.addEventListener("pointercancel", onGlobalRelease, true);
    window.addEventListener("touchend", onGlobalRelease, true);
    return () => {
      window.removeEventListener("pointerup", onGlobalRelease, true);
      window.removeEventListener("pointercancel", onGlobalRelease, true);
      window.removeEventListener("touchend", onGlobalRelease, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) {
      backdropArmedRef.current = false;
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      return;
    }
    if (menuOpen && !pointerDownActiveRef.current && !backdropArmedRef.current && armTimerRef.current === null) {
      scheduleBackdropArm(200);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen || menuPos.mode === "floating") return;
    const el = menuPortalRef.current;
    if (!el || typeof window === "undefined") return;
    const vw = window.innerWidth;
    const width = el.offsetWidth || 220;
    const topPx =
      menuPos.mode === "above"
        ? Math.max(64, Math.min(window.innerHeight - 16, menuPos.anchorTop))
        : Math.max(12, Math.min(window.innerHeight - 64, menuPos.anchorTop));
    let leftPx = isUser ? menuPos.anchorRight - width : menuPos.anchorLeft;
    leftPx = Math.max(12, Math.min(vw - width - 12, leftPx));
    el.style.top = `${topPx}px`;
    el.style.left = `${leftPx}px`;
  }, [menuOpen, menuPos, isUser]);

  const openActionMenu = (fromLongPress = false) => {
    if (isEditing) return;
    if (!isUser && isStreamingLast && !message.content) return;
    const rect = bubbleWrapRef.current?.getBoundingClientRect();
    if (!rect || typeof window === "undefined") {
      setMenuPos({ mode: "floating", anchorTop: 0, anchorLeft: 12, anchorRight: 12 });
    } else if (rect.height > window.innerHeight * 0.58) {
      setMenuPos({ mode: "floating", anchorTop: 0, anchorLeft: rect.left, anchorRight: rect.right });
    } else if (rect.top >= 88) {
      setMenuPos({
        mode: "above",
        anchorTop: rect.top - 8,
        anchorLeft: rect.left,
        anchorRight: rect.right,
      });
    } else if (window.innerHeight - rect.bottom >= 88) {
      setMenuPos({
        mode: "below",
        anchorTop: rect.bottom + 8,
        anchorLeft: rect.left,
        anchorRight: rect.right,
      });
    } else {
      setMenuPos({ mode: "floating", anchorTop: 0, anchorLeft: rect.left, anchorRight: rect.right });
    }
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
    }
    try {
      navigator.vibrate?.(12);
    } catch {
    }
    backdropArmedRef.current = false;
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    scheduleBackdropArm(fromLongPress ? 500 : 250);
    setMenuOpen(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditing || menuOpen) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, [data-no-longpress]")) return;

    clearHoldTimer();
    pointerDownActiveRef.current = true;
    holdOriginRef.current = { x: e.clientX, y: e.clientY };
    setIsHolding(true);
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      holdOriginRef.current = null;
      setIsHolding(false);
      suppressClickRef.current = true;
      suppressContextMenuUntilRef.current = Date.now() + 900;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 450);
      openActionMenu(true);
    }, 420);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!holdOriginRef.current) return;
    const dx = e.clientX - holdOriginRef.current.x;
    const dy = e.clientY - holdOriginRef.current.y;
    if (Math.hypot(dx, dy) > 14) {
      clearHoldTimer();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isEditing) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, [data-no-longpress]")) return;
    e.preventDefault();
    e.stopPropagation();
    if (menuOpen || Date.now() < suppressContextMenuUntilRef.current) return;
    clearHoldTimer();
    openActionMenu(false);
  };

  const handleCopyAction = async () => {
    setMenuOpen(false);
    const ok = await copyTextToClipboard(copyableText);
    if (ok) {
      setCopiedInline(true);
      window.setTimeout(() => setCopiedInline(false), 1600);
      toast.success(t("Copied"));
    }
  };

  const handleEditAction = () => {
    setMenuOpen(false);
    setDraft(displayTextForCount);
    setIsEditing(true);
  };

  const handleDeleteAction = () => {
    setMenuOpen(false);
    onDeleteRef.current?.(message.id);
  };

  const menuBarNode = (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: menuPos.mode === "below" ? -6 : 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: menuPos.mode === "below" ? -6 : 6 }}
      transition={{ duration: 0.14 }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="flex items-center gap-1 rounded-2xl border border-zinc-200 dark:border-white/15 bg-white/95 dark:bg-[#18181c]/95 p-1.5 shadow-2xl backdrop-blur-xl select-none"
    >
      {isUser && onEdit && (
        <button
          type="button"
          onClick={handleEditAction}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Pencil className="h-3.5 w-3.5 text-[var(--brand)]" />
          <span>{t("Edit message")}</span>
        </button>
      )}
      {copyableText.trim().length > 0 && (
        <button
          type="button"
          onClick={() => void handleCopyAction()}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Copy className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-300" />
          <span>{t("Copy")}</span>
        </button>
      )}
      {!isUser && onRegenerate && !isStreamingLast && (
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            if (!disableRegenerate) onRegenerateRef.current?.(message.id);
          }}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-300" />
          <span>{isRu ? "Ещё раз" : t("Retry")}</span>
        </button>
      )}
      {!isUser && !isStreamingLast && (isPro ? variants.length > 1 : Boolean(onRegenerate)) && (
        <button
          type="button"
          onClick={openVariantHistory}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--brand)] hover:bg-[var(--brand-soft)] transition-colors whitespace-nowrap cursor-pointer"
        >
          <HistoryIcon className="h-3.5 w-3.5" />
          <span>
            {isPro && variants.length > 1
              ? (isRu ? `Варианты (${variants.length})` : `Versions (${variants.length})`)
              : (isRu ? "Варианты (Pro)" : "Versions (Pro)")}
          </span>
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={handleDeleteAction}
          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t("Delete")}</span>
        </button>
      )}
    </motion.div>
  );

  const submitEdit = () => {
    const nextVisible = draft.trim();
    const merged = isUser ? mergeUserTextWithAttachments(message.content, nextVisible) : nextVisible;
    if (!merged || merged === message.content) { setIsEditing(false); return; }
    setIsEditing(false);
    onEditRef.current?.(message.id, merged);
  };

  const hasAnyCards = Boolean(
    message.artifacts?.length ||
    message.images?.length ||
    message.webImages?.length ||
    message.calendarEvents?.length ||
    message.taskEvents?.length ||
    message.gmailEvents?.length ||
    message.refusals?.length ||
    message.tabTransitions?.length ||
    message.pendingImage ||
    message.limitCooldown
  );
  const hasWideBlock = !isUser && (
    hasAnyCards ||
    message.reasoning !== undefined ||
    /```|\$\$|\n\|.+\|/.test(message.content || "")
  );
  const shouldRenderBubble = Boolean(
    message.content ||
    message.reasoning !== undefined ||
    isStreamingLast ||
    !hasAnyCards
  );
  const showFooterRow = !isEditing && !isStreamingLast && Boolean(
    message.timestamp || copyableText.trim().length > 0 || showLongTextBtn || (isUser && onEdit) || (!isUser && onRegenerate) || onDelete
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className={`group flex w-full min-w-0 ${isUser ? "justify-end" : "justify-start"}`}
    >
      {menuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px]"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (backdropArmedRef.current) setMenuOpen(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (backdropArmedRef.current) setMenuOpen(false);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />,
          document.body,
        )}
      {menuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          menuPos.mode === "floating" ? (
            <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-3">
              <AnimatePresence>{menuBarNode}</AnimatePresence>
            </div>
          ) : (
            <div
              ref={menuPortalRef}
              className={`fixed z-50 ${menuPos.mode === "above" ? "-translate-y-full" : ""}`}
            >
              <AnimatePresence>{menuBarNode}</AnimatePresence>
            </div>
          ),
          document.body,
        )}

      {variantPickerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setVariantPickerOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-white/12 bg-white dark:bg-[#141418] p-4 sm:p-5 shadow-2xl max-h-[82vh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                    <HistoryIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {isRu ? "Варианты ответа" : "Reply versions"}
                      </h3>
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        <Crown className="h-2.5 w-2.5" />
                        Pro
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isRu
                        ? "Выберите любую прошлую версию ответа после регенерации"
                        : "Pick any previous version generated for this reply"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVariantPickerOpen(false)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 space-y-2 overflow-y-auto pr-1">
                {variants.map((variant, vIdx) => {
                  const isActive = vIdx === activeVariantIdx;
                  const preview = (variant.content || "").replace(/\s+/g, " ").trim().slice(0, 200);
                  const imgCount = variant.images?.length ?? 0;
                  return (
                    <button
                      key={`${message.id}-v-${vIdx}`}
                      type="button"
                      onClick={() => {
                        setVariantPickerOpen(false);
                        if (!isActive) {
                          onSelectVariantRef.current?.(message.id, vIdx);
                        }
                      }}
                      className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                        isActive
                          ? "border-[var(--brand)] bg-[var(--brand-soft)]/50"
                          : "border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-white/[0.03] hover:bg-zinc-100/80 dark:hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {isRu ? `Вариант ${vIdx + 1}` : `Version ${vIdx + 1}`}
                          </span>
                          {variant.timestamp && (
                            <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                              {variant.timestamp}
                            </span>
                          )}
                          {imgCount > 0 && (
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                              · {imgCount} {isRu ? "изобр." : "img"}
                            </span>
                          )}
                        </div>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--brand)] px-2 py-0.5 text-[10px] font-semibold text-white">
                            <Check className="h-2.5 w-2.5" />
                            {isRu ? "Текущий" : "Active"}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 line-clamp-3">
                        {preview || (isRu ? "Ответ без текста" : "Non-text reply")}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}

      <LongTextModal
        isOpen={longTextOpen}
        title={isUser ? t("User message") : t("Assistant reply")}
        subtitle={message.timestamp || undefined}
        initialText={displayTextForCount}
        readOnly={!isUser}
        onClose={() => setLongTextOpen(false)}
        onSave={
          isUser && onUpdateText
            ? (next) =>
                onUpdateTextRef.current?.(
                  message.id,
                  mergeUserTextWithAttachments(message.content, next),
                )
            : undefined
        }
        onSaveAndRegenerate={
          isUser && onEdit
            ? (next) => onEditRef.current?.(message.id, mergeUserTextWithAttachments(message.content, next))
            : undefined
        }
      />

      <div
        ref={bubbleWrapRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={clearHoldTimer}
        onPointerCancel={clearHoldTimer}
        onContextMenu={handleContextMenu}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`relative min-w-0 transition-transform duration-150 ${
          isEditing
            ? "w-full max-w-[94%] sm:max-w-[84%]"
            : isUser
              ? "w-fit max-w-[86%] sm:max-w-[76%]"
              : hasWideBlock
                ? "w-full max-w-full"
                : "w-fit max-w-[92%] sm:max-w-[84%]"
        } ${
          isHolding || menuOpen ? "select-none" : ""
        } ${
          menuOpen ? "z-50 scale-[0.99]" : isHolding ? "scale-[0.985]" : ""
        }`}
      >
        {isUser ? (
          <div className="flex flex-col items-end min-w-0 w-full">
            {isEditing ? (
              <div className="w-full min-w-0 max-w-full rounded-[20px] border border-zinc-300 dark:border-white/15 bg-white dark:bg-[#17171b] p-3 shadow-sm">
                <textarea
                  ref={editTextareaRef}
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onInput={syncEditHeight}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitEdit(); }
                    if (e.key === "Escape") { setIsEditing(false); setDraft(displayTextForCount); }
                  }}
                  rows={2}
                  className="w-full min-h-[56px] resize-none overflow-hidden bg-transparent px-1 py-1 text-[15px] leading-[1.55] text-zinc-900 dark:text-zinc-100 outline-none"
                />
                <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-zinc-100 dark:border-white/[0.07] pt-2">
                  <button
                    type="button"
                    onClick={() => { setIsEditing(false); setDraft(displayTextForCount); }}
                    className="rounded-xl border border-zinc-200 dark:border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    {t("Cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={submitEdit}
                    className="rounded-xl bg-zinc-900 dark:bg-[var(--brand)] px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:hover:brightness-110 transition-colors cursor-pointer"
                  >
                    {t("Save & regenerate")}
                  </button>
                </div>
              </div>
            ) : (
              (() => {
                const parts = splitUserContent(message.content);
                const imageParts = parts.filter((p): p is { type: "image"; url: string; name?: string } => p.type === "image");
                const fileParts = parts.filter((p): p is { type: "file"; name: string; size?: string } => p.type === "file");
                const textParts = parts.filter((p): p is { type: "text"; text: string } => p.type === "text");
                return (
                  <div className="flex flex-col items-end gap-1.5 min-w-0 max-w-full">
                    <div
                      className={`flex flex-col items-end gap-1.5 min-w-0 max-w-full rounded-[20px] transition-shadow ${
                        menuOpen ? "ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-background" : ""
                      }`}
                    >
                      {imageParts.length > 0 && (
                        <div
                          className={
                            imageParts.length === 1
                              ? "max-w-[280px] sm:max-w-[340px]"
                              : "grid grid-cols-2 gap-1.5 max-w-[340px]"
                          }
                        >
                          {imageParts.map((img, idx) => (
                            <img
                              key={idx}
                              src={img.url}
                              alt={img.name || ""}
                              loading="lazy"
                              className={`w-full rounded-[18px] border border-zinc-200/80 dark:border-white/10 object-cover ${
                                imageParts.length === 1 ? "max-h-72" : "aspect-square"
                              }`}
                            />
                          ))}
                        </div>
                      )}
                      {fileParts.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1.5 max-w-full">
                          {fileParts.map((file, idx) => (
                            <div
                              key={idx}
                              className="inline-flex items-center gap-2 rounded-[16px] border border-zinc-200/90 dark:border-white/10 bg-white dark:bg-[#19191d] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 max-w-full min-w-0"
                            >
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-[var(--brand)]">
                                <FileText className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0 text-left">
                                <div className="font-medium truncate max-w-[190px] sm:max-w-[240px]">{file.name}</div>
                                {file.size && (
                                  <div className="text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums uppercase">{file.size}</div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {textParts.map((p, idx) => (
                        <div
                          key={idx}
                          className="ig-bubble ig-bubble--user w-fit max-w-full min-w-0 rounded-[20px] rounded-br-[6px] bg-zinc-900 border border-zinc-900/90 text-white dark:bg-[var(--brand-bubble-bg)] dark:border-[var(--brand-border)] dark:text-white px-4 py-2.5 text-[15px] leading-[1.55] whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word]"
                        >
                          {p.text.replace(/\*\*(.+?)\*\*/g, "$1")}
                        </div>
                      ))}
                    </div>

                    {showFooterRow && (
                      <div className="mt-0.5 pr-1 flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                        {showLongTextBtn && (
                          <button
                            type="button"
                            onClick={() => setLongTextOpen(true)}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <Maximize2 className="h-3 w-3" />
                            <span>{t("Full text")}</span>
                          </button>
                        )}
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          {copyableText.trim().length > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleCopyAction()}
                              title={t("Copy")}
                              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
                            >
                              {copiedInline ? <Check className="h-3 w-3 text-brand" /> : <Copy className="h-3 w-3" />}
                            </button>
                          )}
                          {onEdit && (
                            <button
                              type="button"
                              onClick={handleEditAction}
                              title={t("Edit message")}
                              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                          {onDelete && (
                            <button
                              type="button"
                              onClick={handleDeleteAction}
                              title={t("Delete")}
                              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-500/10 dark:hover:text-red-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        {message.timestamp && (
                          <span className="tabular-nums select-none">{message.timestamp}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        ) : (
          <div className="flex flex-col items-start min-w-0 w-full">
            <div className="min-w-0 w-full">
              {shouldRenderBubble && (
                <div className="ig-msg-head" aria-hidden="true">
                  <span className="ig-avatar">
                    <span
                      className="logo-mark h-3.5 w-3.5"
                      style={{ WebkitMaskImage: `url(${logoAsset})`, maskImage: `url(${logoAsset})` }}
                    />
                  </span>
                  <span className="ig-msg-head__name">IGseek</span>
                  {isStreamingLast && <span className="ig-typing"><i /><i /><i /></span>}
                </div>
              )}
              {shouldRenderBubble && (
                <div
                  className={`ig-bubble ig-bubble--ai ${hasWideBlock ? "w-full" : "w-fit"} max-w-full min-w-0 overflow-hidden rounded-[20px] rounded-tl-[6px] border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/90 dark:bg-[#151518] px-4 py-3 text-zinc-900 dark:text-zinc-100 break-words [overflow-wrap:anywhere] [word-break:break-word] transition-shadow ${
                    menuOpen ? "ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-background" : ""
                  }`}
                >
                  {message.reasoning !== undefined && (
                    <div className="mb-2.5 overflow-hidden rounded-[12px] border border-zinc-200/70 dark:border-white/[0.07] bg-white/75 dark:bg-white/[0.03]">
                      <button
                        type="button"
                        onClick={() => setShowReasoning((v) => !v)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-[12px] font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <Brain className="h-3.5 w-3.5 text-brand shrink-0" />
                        <span>{t("Thinking")}</span>
                        {isStreamingLast && !message.content && (
                          <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />
                        )}
                        <ChevronDown
                          className={`ml-auto h-3.5 w-3.5 text-zinc-400 transition-transform ${showReasoning ? "" : "-rotate-90"}`}
                        />
                      </button>
                      {showReasoning && message.reasoning && (
                        <div className="border-t border-zinc-200/60 dark:border-white/[0.06] px-3 py-2.5 text-[12px] leading-relaxed text-zinc-500 dark:text-zinc-400 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {message.reasoning}
                        </div>
                      )}
                    </div>
                  )}
                  {message.content ? (
                    <div className="min-w-0 max-w-full">
                      <div className="prose prose-sm dark:prose-invert max-w-none min-w-0 text-[15px] leading-[1.6] break-words [overflow-wrap:anywhere] [word-break:break-word] prose-p:my-2 prose-p:leading-[1.6] prose-headings:mt-3 prose-headings:mb-1.5 prose-headings:font-semibold prose-headings:tracking-tight prose-headings:break-words prose-h1:text-lg prose-h2:text-base prose-h3:text-[15px] prose-a:text-brand">
                        <MemoMarkdown content={message.content} />
                        {isStreamingLast && (
                          <span className="inline-block h-3.5 w-1.5 -mb-0.5 ml-0.5 animate-pulse rounded-[1px] bg-brand" />
                        )}
                      </div>
                    </div>
                  ) : (
                    !message.reasoning && !hasAnyCards && (
                      isStreamingLast ? (
                        <div className="flex items-center gap-2 text-[13px] text-zinc-500 dark:text-zinc-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
                          <span>{t("Thinking")}…</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-[13px] text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("No response received. Please try sending your request again.")}</span>
                        </div>
                      )
                    )
                  )}
                </div>
              )}

              {message.artifacts?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.artifacts.map((a) => (
                    <ArtifactCard key={a.id} artifact={a} />
                  ))}
                </div>
              ) : null}
              {message.imageFallbackNotice && (
                <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="leading-relaxed">{message.imageFallbackNotice}</span>
                </div>
              )}
              {message.pendingImage && (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  <ImageGenerationPlaceholder
                    title={message.pendingImage.title}
                    prompt={message.pendingImage.prompt}
                  />
                </div>
              )}
              {message.images?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.images.map((img) => (
                    <GeneratedImageCard key={img.id} image={img} />
                  ))}
                </div>
              ) : null}
              {message.webImages?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.webImages.map((wi) => (
                    <WebImageCard key={wi.id} payload={wi} />
                  ))}
                </div>
              ) : null}
              {message.calendarEvents?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.calendarEvents.map((evt, idx) => (
                    <CalendarEventCard key={evt.id || idx} event={evt} />
                  ))}
                </div>
              ) : null}
              {message.taskEvents?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.taskEvents.map((taskItem, idx) => (
                    <TaskEventCard key={taskItem.id || idx} task={taskItem} />
                  ))}
                </div>
              ) : null}
              {message.gmailEvents?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.gmailEvents.map((g, idx) => (
                    <GmailEventCard key={g.id || idx} email={g} />
                  ))}
                </div>
              ) : null}
              {message.notifications?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.notifications.map((n, idx) => (
                    <NotificationEventCard key={n.id || idx} notification={n} />
                  ))}
                </div>
              ) : null}
              {message.refusals?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.refusals.map((ref, idx) => (
                    <RefusalEventCard key={idx} refusal={ref} />
                  ))}
                </div>
              ) : null}
              {message.tabTransitions?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.tabTransitions.map((trans, idx) => (
                    <TabTransitionCard
                      key={idx}
                      transition={trans}
                      onNavigate={(targetTab, prompt) => {
                        window.dispatchEvent(new CustomEvent("igseek:navigate-tab", { detail: targetTab }));
                        toast.success(`${t("Opening tab:")} ${targetTab.toUpperCase()}`);
                      }}
                    />
                  ))}
                </div>
              ) : null}
              {message.limitCooldown ? (
                <div className="mt-2 w-full min-w-0">
                  <LimitCooldownCard
                    scope={message.limitCooldown.scope}
                    used={message.limitCooldown.used}
                    limit={message.limitCooldown.limit}
                    resetAt={message.limitCooldown.resetAt}
                  />
                </div>
              ) : null}

              {showFooterRow && (
                <div className="mt-1.5 pl-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                  {message.timestamp && (
                    <span className="tabular-nums select-none">{message.timestamp}</span>
                  )}
                  {showLongTextBtn && (
                    <button
                      type="button"
                      onClick={() => setLongTextOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <Maximize2 className="h-3 w-3" />
                      <span>{t("Full text")}</span>
                    </button>
                  )}
                  <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    {copyableText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCopyAction()}
                        title={t("Copy")}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07] transition-colors cursor-pointer"
                      >
                        {copiedInline ? <Check className="h-3 w-3 text-brand" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                    {!isUser && copyableText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isPro) {
                            toast.info("Озвучка ответов ИИ доступна в IGseek Pro");
                            onOpenSubscription?.();
                            return;
                          }
                          toggleSpeechForMessage(message.id, copyableText);
                        }}
                        title={isSpeaking ? "Остановить озвучку" : "Озвучить ответ (Pro)"}
                        className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                          isSpeaking
                            ? "text-amber-600 bg-amber-500/15 dark:text-amber-400"
                            : "text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07]"
                        }`}
                      >
                        {isSpeaking ? <Square className="h-2.5 w-2.5 fill-current" /> : <Volume2 className="h-3 w-3" />}
                      </button>
                    )}
                    {!isUser && onRegenerate && (
                      <button
                        type="button"
                        disabled={disableRegenerate}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || disableRegenerate) return;
                          regenLongPressedRef.current = false;
                          if (regenHoldTimerRef.current) window.clearTimeout(regenHoldTimerRef.current);
                          regenHoldTimerRef.current = window.setTimeout(() => {
                            regenHoldTimerRef.current = null;
                            regenLongPressedRef.current = true;
                            openVariantHistory();
                          }, 420);
                        }}
                        onPointerUp={() => {
                          if (regenHoldTimerRef.current) {
                            window.clearTimeout(regenHoldTimerRef.current);
                            regenHoldTimerRef.current = null;
                          }
                        }}
                        onPointerCancel={() => {
                          if (regenHoldTimerRef.current) {
                            window.clearTimeout(regenHoldTimerRef.current);
                            regenHoldTimerRef.current = null;
                          }
                        }}
                        onPointerLeave={() => {
                          if (regenHoldTimerRef.current) {
                            window.clearTimeout(regenHoldTimerRef.current);
                            regenHoldTimerRef.current = null;
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (regenHoldTimerRef.current) {
                            window.clearTimeout(regenHoldTimerRef.current);
                            regenHoldTimerRef.current = null;
                          }
                          openVariantHistory();
                        }}
                        onClick={() => {
                          if (regenLongPressedRef.current) {
                            regenLongPressedRef.current = false;
                            return;
                          }
                          if (!disableRegenerate) onRegenerateRef.current?.(message.id);
                        }}
                        title={
                          isRu
                            ? "Ещё раз (зажмите для выбора прошлых вариантов · Pro)"
                            : "Retry (hold to switch past versions · Pro)"
                        }
                        className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07] disabled:opacity-40 transition-colors cursor-pointer select-none"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span className="text-[11px]">{isRu ? "Ещё раз" : t("Retry")}</span>
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        onClick={handleDeleteAction}
                        title={t("Delete")}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-500/10 dark:hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {!isUser && isPro && variants.length > 1 && (
                    <button
                      type="button"
                      onClick={openVariantHistory}
                      title={isRu ? "Выбрать вариант ответа" : "Switch reply version"}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand)] hover:opacity-85 transition-opacity cursor-pointer"
                    >
                      <HistoryIcon className="h-2.5 w-2.5" />
                      <span className="tabular-nums">{activeVariantIdx + 1}/{variants.length}</span>
                    </button>
                  )}
                  {message.memorySaved && (
                    <>
                      <span className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
                        <NotebookText className="h-3 w-3 text-brand" />
                        <span>{t("Memory updated")}</span>
                        <button
                          type="button"
                          onClick={() => window.dispatchEvent(new CustomEvent("igseek:open-memory"))}
                          className="font-medium text-brand hover:underline cursor-pointer"
                        >
                          {t("open HUD")}
                        </button>
                      </span>
                    </>
                  )}
                </div>
              )}

              {!showFooterRow && message.memorySaved && (
                <div className="mt-1.5 pl-1 inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <NotebookText className="h-3 w-3 text-brand" />
                  <span>{t("Memory updated")}</span>
                  <span className="text-zinc-300 dark:text-zinc-700">·</span>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("igseek:open-memory"))}
                    className="font-medium text-brand hover:underline cursor-pointer"
                  >
                    {t("open HUD")}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}, (prev, next) =>
  prev.message === next.message &&
  prev.isStreamingLast === next.isStreamingLast &&
  prev.isPro === next.isPro &&
  prev.disableRegenerate === next.disableRegenerate
);

function PageHeader({
  title,
  description,
  badge,
  actions,
}: {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="ig-page-header mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-foreground md:text-[28px]">
            <LetterReveal text={title} delay={0.1} />
          </h1>
          {badge && <span className="fx-rise fx-rise-1">{badge}</span>}
        </div>
        {description && (
          <p className="fx-rise fx-rise-1 mt-1.5 max-w-xl text-[14px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="fx-rise fx-rise-2 flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function LockedShell({
  title,
  description,
  icon: _icon,
  isAuthed,
  onRequireAuth,
  children,
}: {
  title: string;
  description: string;
  icon: typeof Compass;
  isAuthed: boolean;
  onRequireAuth: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          !isAuthed ? (
            <button
              onClick={onRequireAuth}
              className="glass-button-brand shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-transform"
            >
              <LogIn className="h-3.5 w-3.5" /> {t("Sign in")}
            </button>
          ) : undefined
        }
      />
      <div className={isAuthed ? "" : "relative"}>
        <div className={isAuthed ? "" : "pointer-events-none select-none blur-[2px] opacity-60"}>{children}</div>
        {!isAuthed && (
          <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-6">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-border bg-background/90 px-4 py-2 text-xs text-muted-foreground backdrop-blur">
              <Lock className="h-3.5 w-3.5 text-brand" />
              {t("Sign in to unlock")} {title.toLowerCase()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type DiscoverItem = { tag: string; title: string; url: string; source: string };
const DISCOVER_ITEMS: DiscoverItem[] = [
  { tag: "Trends", title: "Google Trends — real-time search trends", url: "https://trends.google.com/trends/", source: "trends.google.com" },
  { tag: "Trends", title: "Exploding Topics — emerging niches", url: "https://explodingtopics.com/", source: "explodingtopics.com" },
  { tag: "Social", title: "TikTok Creative Center — trending hashtags", url: "https://ads.tiktok.com/business/creativecenter/pc/en", source: "tiktok.com" },
  { tag: "Video", title: "YouTube Trending", url: "https://www.youtube.com/feed/trending", source: "youtube.com" },
  { tag: "News", title: "Hacker News — tech front page", url: "https://news.ycombinator.com/", source: "news.ycombinator.com" },
  { tag: "News", title: "Reddit — r/popular", url: "https://www.reddit.com/r/popular/", source: "reddit.com" },
  { tag: "Design", title: "Dribbble — visual inspiration", url: "https://dribbble.com/shots/popular", source: "dribbble.com" },
  { tag: "Design", title: "Behance — creative work", url: "https://www.behance.net/", source: "behance.net" },
  { tag: "Product", title: "Product Hunt — new launches", url: "https://www.producthunt.com/", source: "producthunt.com" },
];

function DiscoverView() {
  const t = useT();
  return (
    <div>
      <PageHeader
        title={t("Discover")}
        description={t("Curated links to the live web — trends, launches and inspiration. Opens in a new tab.")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {DISCOVER_ITEMS.map((i) => (
          <a
            key={i.url}
            href={i.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group rounded-xl border border-border p-4 transition-colors hover:border-brand/40 hover:bg-accent/40"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-accent/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{t(i.tag)}</span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground group-hover:text-brand transition-colors" />
            </div>
            <div className="mt-3 text-sm font-medium">{t(i.title)}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{i.source}</div>
          </a>
        ))}
      </div>
    </div>
  );
}

function AnalyticsView({ isAuthed, onRequireAuth }: { isAuthed: boolean; onRequireAuth: () => void }) {
  const t = useT();
  const bars = [42, 58, 36, 74, 66, 88, 71];
  const days = [t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat"), t("Sun")];
  return (
    <LockedShell
      title={t("Analytics")}
      description={t("Track performance metrics and engagement patterns across your content.")}
      icon={BarChart3}
      isAuthed={isAuthed}
      onRequireAuth={onRequireAuth}
    >
      <div className="grid grid-cols-3 gap-3">
        {[
          { l: t("Followers"), v: "48,204", d: "+2.1%" },
          { l: t("Reach (7d)"), v: "312K", d: "+14%" },
          { l: t("Engagement"), v: "6.8%", d: "+0.4%" },
        ].map((k) => (
          <div key={k.l} className="rounded-xl border border-border p-4">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k.l}</div>
            <div className="mt-1 text-xl font-semibold">{k.v}</div>
            <div className="mt-0.5 text-[11px] text-brand">{k.d}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-border p-4">
        <div className="text-sm font-medium">{t("Weekly reach")}</div>
        <div className="mt-4 flex h-32 items-end gap-3">
          {bars.map((h, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
              <div className="w-full rounded-t bg-brand/70" style={{ height: `${h}%` }} />
              <div className="text-[10px] text-muted-foreground">{days[i]}</div>
            </div>
          ))}
        </div>
      </div>
    </LockedShell>
  );
}

type ChatRow = { id: string; title: string; updated_at: string; is_saved: boolean; project_id: string | null };
type ProjectRow = { id: string; name: string; updated_at: string };

function LibraryView({
  isAuthed,
  onRequireAuth,
  projects,
  chats,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onAssignChat,
  onOpenChat,
  onOpenEngineChat,
  onCreateEngineChatInProject,
  onCreateRegularChatInProject,
  engineChatIds,
  userId,
  onRequestConfirm,
}: {
  isAuthed: boolean;
  onRequireAuth: () => void;
  projects: ProjectRow[];
  chats: ChatRow[];
  onCreateProject: (name: string) => Promise<ProjectRow | null>;
  onRenameProject: (id: string, name: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onAssignChat: (chatId: string, projectId: string | null) => Promise<void>;
  onOpenChat: (id: string) => void;
  onOpenEngineChat: (id: string) => void;
  onCreateEngineChatInProject: (projectId: string) => void;
  onCreateRegularChatInProject: (projectId: string) => void;
  engineChatIds?: Set<string>;
  userId: string | null;
  onRequestConfirm?: (cfg: ConfirmDialogConfig) => void;
}) {
  const t = useT();
  const [libTab, setLibTab] = useState<"files" | "projects">("files");
  const [fileQuery, setFileQuery] = useState("");
  const [fileCategory, setFileCategory] = useState<"all" | "image" | "doc" | "artifact" | "flow">("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string; source: string } | null>(null);
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renamingFileName, setRenamingFileName] = useState("");

  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<Array<Artifact & { chatId: string }>>([]);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [cloudMediaMsgs, setCloudMediaMsgs] = useState<CloudChatMessageForLibrary[]>([]);

  useEffect(() => {
    const onUpdated = () => setRefreshKey((k) => k + 1);
    window.addEventListener("igseek:library-updated", onUpdated);
    return () => window.removeEventListener("igseek:library-updated", onUpdated);
  }, []);

  useEffect(() => {
    if (!userId || userId === GUEST_ID || userId.startsWith("local_")) {
      setCloudMediaMsgs([]);
      return;
    }
    const unsub = subscribeCloudChatMediaForLibrary(userId, (items) => {
      setCloudMediaMsgs(items);
    });
    return () => {
      unsub();
    };
  }, [userId]);

  const getLibFlowHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-flow-session": getFlowSessionId(),
    };
    try {
      const { data } = await Promise.race([
        supabase.auth.getSession(),
        new Promise<{ data: { session: null } }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), 2500),
        ),
      ]);
      if (data.session?.access_token) {
        headers.authorization = `Bearer ${data.session.access_token}`;
      }
    } catch {}
    return headers;
  };

  useEffect(() => {
    let cancelled = false;
    if (!userId || userId === GUEST_ID) return;
    (async () => {
      try {
        const headers = await getLibFlowHeaders();
        if (cancelled) return;
        const res = await fetch("/api/flow", {
          method: "POST",
          headers,
          body: JSON.stringify({ action: "list_library", projectId: openProjectId || null, includeContent: true }),
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && Array.isArray(json.files) && json.files.length > 0) {
          const textFiles = json.files.filter((f: any) => f.isText && typeof f.content === "string");
          if (textFiles.length > 0) {
            upsertFlowLibraryFiles(
              textFiles.map((f: any) => ({
                name: f.name,
                type: f.type || "document",
                content: f.content,
                projectId: f.projectId ?? openProjectId ?? null,
              }))
            );
          }
        }
      } catch {
      }
    })();
    return () => { cancelled = true; };
  }, [openProjectId, userId]);

  const openProject = openProjectId ? projects.find((p) => p.id === openProjectId) ?? null : null;
  const projectChats = useMemo(
    () => chats.filter((c) => c.project_id === openProjectId),
    [chats, openProjectId],
  );
  const unassignedChats = useMemo(
    () => chats.filter((c) => !c.project_id),
    [chats],
  );

  useEffect(() => {
    let cancelled = false;
    if (!openProjectId || !userId || projectChats.length === 0) {
      setArtifacts([]);
      return;
    }
    if (userId === GUEST_ID) {
      const store = readGuestStore();
      const flat: Array<Artifact & { chatId: string }> = [];
      for (const c of projectChats) {
        const msgs = store.messages[c.id] ?? [];
        for (const m of msgs) {
          if (Array.isArray(m.artifacts)) {
            for (const a of m.artifacts) flat.push({ ...a, chatId: c.id });
          }
        }
      }
      setArtifacts(flat);
      return;
    }
    (async () => {
      const ids = projectChats.map((c) => c.id);
      const { data } = await supabase
        .from("chat_messages")
        .select("chat_id, artifacts")
        .eq("user_id", userId)
        .in("chat_id", ids)
        .not("artifacts", "is", null);
      if (cancelled || !data) return;
      const flat: Array<Artifact & { chatId: string }> = [];
      for (const row of data) {
        const arr = (row.artifacts as Artifact[] | null) ?? [];
        for (const a of arr) flat.push({ ...a, chatId: row.chat_id as string });
      }
      setArtifacts(flat);
    })();
    return () => { cancelled = true; };
  }, [openProjectId, userId, projectChats]);

  const allLibraryFiles = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      type: "image" | "doc" | "artifact";
      dataUrl?: string;
      url?: string;
      content?: string;
      chatId: string;
      chatTitle: string;
      messageId: string;
      timestamp?: string;
      source: "user_upload" | "generated" | "artifact" | "flow";
      snippet?: string;
      flowFileId?: string;
      projectId?: string | null;
    }> = [];

    const flowFiles = readFlowLibraryFiles();
    const projNameMap = new Map<string, string>();
    projects.forEach((p) => projNameMap.set(p.id, p.name));

    for (const ff of flowFiles) {
      const isDataUrl = typeof ff.content === "string" && ff.content.startsWith("data:");
      const isCorrupted = typeof ff.content === "string" && ff.content.startsWith("PK\u0003\u0004");
      const mappedType: "image" | "doc" | "artifact" =
        ff.type === "image" || (isDataUrl && ff.content.startsWith("data:image/"))
          ? "image"
          : ff.type === "code" || ff.type === "data" || ff.type === "artifact"
            ? "artifact"
            : "doc";
      const projLabel = ff.projectId ? projNameMap.get(ff.projectId) || t("Project") : null;
      list.push({
        id: ff.id,
        flowFileId: ff.id,
        name: ff.name,
        type: mappedType,
        ...(isDataUrl
          ? { dataUrl: ff.content }
          : isCorrupted
            ? {}
            : {
                content: ff.content,
                dataUrl: `data:text/plain;charset=utf-8,${encodeURIComponent(ff.content || "")}`,
              }),
        chatId: "",
        chatTitle: ff.taskTitle ? `Flow: ${ff.taskTitle}${projLabel ? ` (${projLabel})` : ""}` : `Flow${projLabel ? ` (${projLabel})` : ""}`,
        messageId: "",
        timestamp: ff.updatedAt,
        source: "flow",
        snippet: isDataUrl || isCorrupted ? ff.name : (ff.content || "").slice(0, 140),
        projectId: ff.projectId,
      });
    }

    const chatTitleMap = new Map<string, string>();
    chats.forEach((c) => chatTitleMap.set(c.id, c.title));

    const appendMessagesMedia = (chatId: string, msgs: Array<{ id: string; content?: string; images?: any[]; artifacts?: any[] }>) => {
      const title = chatTitleMap.get(chatId) || t("Chat");
      for (const m of msgs) {
        if (!m) continue;
        if (m.content) {
          const matches = [...m.content.matchAll(/!\[([^\]]*)\]\((data:[^)]+)\)/g)];
          for (const match of matches) {
            const name = match[1] || t("Attached file");
            const dataUrl = match[2];
            const isImg = dataUrl.startsWith("data:image/");
            list.push({
              id: `${m.id}_${name}`,
              name,
              type: isImg ? "image" : "doc",
              dataUrl,
              chatId,
              chatTitle: title,
              messageId: m.id,
              source: "user_upload",
            });
          }
        }
        if (Array.isArray(m.images)) {
          for (const img of m.images) {
            list.push({
              id: img.id || `${m.id}_img`,
              name: img.title || t("Generated photo"),
              type: "image",
              dataUrl: img.dataUrl,
              chatId,
              chatTitle: title,
              messageId: m.id,
              source: "generated",
              snippet: img.prompt,
            });
          }
        }
        if (Array.isArray(m.artifacts)) {
          for (const art of m.artifacts) {
            list.push({
              id: art.id || `${m.id}_art`,
              name: art.title ? (art.title.includes(".") ? art.title : `${art.title}.${art.language || "txt"}`) : `${t("Artifact")}.txt`,
              type: "artifact",
              content: art.content || "",
              dataUrl: `data:text/plain;charset=utf-8,${encodeURIComponent(art.content || "")}`,
              chatId,
              chatTitle: title,
              messageId: m.id,
              source: "artifact",
              snippet: art.description || art.content?.slice(0, 80),
            });
          }
        }
      }
    };

    if (userId && userId !== GUEST_ID) {
      const byChat = new Map<string, CloudChatMessageForLibrary[]>();
      for (const msg of cloudMediaMsgs) {
        const cid = msg.chatId || "cloud";
        const arr = byChat.get(cid) ?? [];
        arr.push(msg);
        byChat.set(cid, arr);
      }
      for (const [cid, msgs] of byChat.entries()) {
        appendMessagesMedia(cid, msgs);
      }
    } else {
      const store = readGuestStore();
      for (const [chatId, msgs] of Object.entries(store.messages)) {
        if (!Array.isArray(msgs)) continue;
        appendMessagesMedia(chatId, msgs);
      }
    }

    return list;
  }, [chats, projects, cloudMediaMsgs, userId, refreshKey]);

  const filteredLibraryFiles = useMemo(() => {
    return allLibraryFiles.filter((item) => {
      const matchesSearch =
        !fileQuery.trim() ||
        item.name.toLowerCase().includes(fileQuery.trim().toLowerCase()) ||
        item.chatTitle.toLowerCase().includes(fileQuery.trim().toLowerCase());
      const matchesCat =
        fileCategory === "all" ||
        (fileCategory === "flow" ? item.source === "flow" : item.type === fileCategory);
      return matchesSearch && matchesCat;
    });
  }, [allLibraryFiles, fileQuery, fileCategory]);

  const handleDownload = async (file: typeof allLibraryFiles[0]) => {
    try {
      await downloadBrowserFile(file.name || "attachment", file.dataUrl || file.url, file.content);
      toast.success(`${t("File downloaded:")} ${file.name}`);
    } catch (e: any) {
      toast.error(e?.message || t("Download failed"));
    }
  };

  const startInlineRename = (file: typeof allLibraryFiles[0]) => {
    setRenamingFileId(file.id);
    setRenamingFileName(file.name);
  };

  const commitInlineRename = async (file: typeof allLibraryFiles[0], rawName: string) => {
    setRenamingFileId(null);
    const clean = rawName.trim();
    if (!clean || clean === file.name) return;

    if (file.source === "flow" && file.flowFileId) {
      const updated = renameStoredFlowLibraryFile(file.flowFileId, clean);
      if (updated) {
        void (async () => {
          const headers = await getLibFlowHeaders();
          await fetch("/api/flow", {
            method: "POST",
            headers,
            body: JSON.stringify({
              action: "rename_library_file",
              oldName: file.name,
              newName: clean,
              projectId: file.projectId ?? null,
            }),
          });
        })().catch(() => {});
        toast.success(`${t("File renamed to:")} ${clean}`);
        setRefreshKey((k) => k + 1);
      }
      return;
    }

    if (userId && userId !== GUEST_ID && file.messageId) {
      const ok = await renameCloudChatMediaItem(file.messageId, file.name, clean);
      if (ok) {
        toast.success(`${t("File renamed to:")} ${clean}`);
        setRefreshKey((k) => k + 1);
      }
      return;
    }

    const store = readGuestStore();
    const msgs = store.messages[file.chatId];
    if (msgs) {
      store.messages[file.chatId] = msgs.map((m) => {
        if (m.id !== file.messageId) return m;
        let content = m.content || "";
        if (content.includes(`![${file.name}]`)) {
          content = content.replaceAll(`![${file.name}]`, `![${clean}]`);
        }
        const images = m.images?.map((img) => (img.title === file.name ? { ...img, title: clean } : img));
        const artifactsArr = m.artifacts?.map((art) => (art.title === file.name ? { ...art, title: clean } : art));
        return { ...m, content, images, artifacts: artifactsArr };
      });
      writeGuestStore(store);
      toast.success(`${t("File renamed to:")} ${clean}`);
      setRefreshKey((k) => k + 1);
    }
  };

  const performDeleteFile = async (file: typeof allLibraryFiles[0]) => {
    if (file.source === "flow" && file.flowFileId) {
      const removed = deleteStoredFlowLibraryFile(file.flowFileId);
      if (removed) {
        void (async () => {
          const headers = await getLibFlowHeaders();
          await fetch("/api/flow", {
            method: "POST",
            headers,
            body: JSON.stringify({
              action: "delete_library_file",
              name: file.name,
              projectId: file.projectId ?? null,
            }),
          });
        })().catch(() => {});
        toast.success(`${t("File deleted:")} ${file.name}`);
        setRefreshKey((k) => k + 1);
      }
      return;
    }

    if (userId && userId !== GUEST_ID && file.messageId) {
      const ok = await deleteCloudChatMediaItem(file.messageId, file.name);
      if (ok) {
        toast.success(`${t("File deleted:")} ${file.name}`);
        setRefreshKey((k) => k + 1);
      }
      return;
    }

    const store = readGuestStore();
    const msgs = store.messages[file.chatId];
    if (msgs) {
      store.messages[file.chatId] = msgs.map((m) => {
        if (m.id !== file.messageId) return m;
        let content = m.content || "";
        const escaped = file.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        content = content.replace(new RegExp(`!\\[${escaped}\\]\\(data:[^)]+\\)\\n?`, "g"), "").trim();
        const images = m.images?.filter((img) => img.title !== file.name);
        const artifactsArr = m.artifacts?.filter((art) => art.title !== file.name && `${art.title}.${art.language}` !== file.name);
        return { ...m, content, images, artifacts: artifactsArr };
      });
      writeGuestStore(store);
      toast.success(`${t("File deleted:")} ${file.name}`);
      setRefreshKey((k) => k + 1);
    }
  };

  const handleDelete = (file: typeof allLibraryFiles[0]) => {
    if (onRequestConfirm) {
      onRequestConfirm({
        title: t("Delete file from Library?"),
        itemLabel: file.name,
        confirmLabel: t("Delete"),
        cancelLabel: t("Cancel"),
        variant: "danger",
        onConfirm: () => performDeleteFile(file),
      });
    } else {
      void performDeleteFile(file);
    }
  };

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    const p = await onCreateProject(name);
    setCreating(false);
    setNewName("");
    if (p) setOpenProjectId(p.id);
  };

  return (
    <LockedShell
      title={t("Library")}
      description={t("All attached files across all chats and project workspaces.")}
      icon={Library}
      isAuthed={isAuthed}
      onRequireAuth={onRequireAuth}
    >
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4" onClick={() => setPreviewFile(null)}>
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-background p-5 shadow-2xl space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground truncate">{previewFile.name}</h3>
                <span className="text-[11px] text-muted-foreground">{previewFile.source}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(previewFile.content || "");
                    toast.success(t("Copied"));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                  title={t("Copy")}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("Copy")}</span>
                </button>
                <button
                  onClick={() => void downloadBrowserFile(previewFile.name, undefined, previewFile.content)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                  title={t("Download")}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("Download")}</span>
                </button>
                <button onClick={() => setPreviewFile(null)} className="rounded-lg p-1.5 hover:bg-surface-elevated text-muted-foreground hover:text-foreground cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="max-h-[60vh] overflow-y-auto rounded-xl border border-border/60 bg-zinc-950 p-4 text-xs font-mono text-zinc-100 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {previewFile.content || t("(file is empty)")}
            </pre>
          </div>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3.5">
        <div className="inline-flex items-center rounded-xl border border-border/70 bg-surface-elevated/70 p-1">
          <button
            onClick={() => setLibTab("files")}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              libTab === "files"
                ? "bg-zinc-900 text-white dark:bg-[var(--brand)] dark:text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>{t("All files & attachments")}</span>
            <span className={`font-mono text-[11px] tabular-nums ${libTab === "files" ? "opacity-80" : "text-muted-foreground/70"}`}>
              {allLibraryFiles.length}
            </span>
          </button>
          <button
            onClick={() => setLibTab("projects")}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              libTab === "projects"
                ? "bg-zinc-900 text-white dark:bg-[var(--brand)] dark:text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Folder className="h-3.5 w-3.5" />
            <span>{t("Projects")}</span>
            <span className={`font-mono text-[11px] tabular-nums ${libTab === "projects" ? "opacity-80" : "text-muted-foreground/70"}`}>
              {projects.length}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            const input = document.createElement("input");
            input.type = "file";
            input.multiple = true;
            input.onchange = async (e) => {
              const picked = Array.from((e.target as HTMLInputElement).files || []);
              for (const f of picked) {
                try {
                  await addFileToUnifiedLibrary(f, { projectId: openProjectId || null, taskTitle: t("Library") });
                  toast.success(`${t("Added to Library:")} ${f.name}`);
                } catch {
                  toast.error(`${t("Failed to read file:")} ${f.name}`);
                }
              }
              setRefreshKey((k) => k + 1);
            };
            input.click();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-[var(--brand)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 transition-all shadow-sm cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{t("Upload to Library")}</span>
        </button>
      </div>

      {libTab === "files" ? (
        <div>
          <div className="mb-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder={t("Search by file, chat, or Flow name…")}
                className="w-full rounded-xl border border-border/80 bg-surface/60 pl-9 pr-3 py-2 text-xs outline-none focus:border-brand transition-colors"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0 overflow-x-auto pb-1 sm:pb-0">
              {[
                { id: "all", label: t("All") },
                { id: "flow", label: t("From Flow") },
                { id: "image", label: t("Images") },
                { id: "doc", label: t("Docs & Code") },
                { id: "artifact", label: t("Artifacts") },
              ].map((c) => (
                <button
                  key={c.id}
                  onClick={() => setFileCategory(c.id as any)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                    fileCategory === c.id
                      ? "bg-brand/15 text-brand border border-brand/30"
                      : "border border-transparent text-muted-foreground hover:text-foreground hover:bg-surface-elevated/70"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLibraryFiles.length === 0 ? (
            <div className="igseek-empty-state rounded-xl border border-dashed border-border/70 p-10 text-center">
              <Paperclip className="mx-auto h-7 w-7 text-muted-foreground/50 mb-2.5" />
              <div className="text-sm font-semibold">{t("No files found")}</div>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                {t("Attach files in chat or create documents in Flow — they will automatically appear here.")}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredLibraryFiles.map((file) => {
                const isRenaming = renamingFileId === file.id;
                const typeLabel =
                  file.type === "image"
                    ? file.source === "generated"
                      ? t("AI Art")
                      : t("Photo")
                    : file.source === "flow"
                      ? "Flow"
                      : file.type === "artifact"
                        ? t("Artifact")
                        : t("Document");
                return (
                <div
                  key={file.id}
                  className="group flex flex-col justify-between rounded-xl border border-border/80 bg-surface/60 p-3.5 hover:border-brand/45 transition-all"
                >
                  <div>
                    {file.type === "image" && file.dataUrl ? (
                      <div className="relative mb-3 h-36 w-full overflow-hidden rounded-lg bg-surface-elevated border border-border/60">
                        <img src={file.dataUrl} alt={file.name} className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                      </div>
                    ) : (
                      <div
                        onClick={() => {
                          if (file.content !== undefined || file.dataUrl) {
                            const rawSrc = file.content && !file.content.startsWith("data:") && !file.content.startsWith("PK\u0003\u0004")
                              ? file.content
                              : "";
                            if (rawSrc) {
                              setPreviewFile({ name: file.name, content: rawSrc, source: file.chatTitle });
                            } else if (file.dataUrl) {
                              setPreviewFile({ name: file.name, content: "Извлечение текста документа...", source: file.chatTitle });
                              void (async () => {
                                try {
                                  const { decodeBase64DataUrlToBytes, isRichDocumentExtension } = await import("@/lib/word-parser");
                                  const decoded = decodeBase64DataUrlToBytes(file.dataUrl || "");
                                  if (decoded && (isRichDocumentExtension(file.name) || file.name.toLowerCase().endsWith(".pdf"))) {
                                    const { parseAttachment } = await import("@/lib/file-parsers");
                                    const res = await parseAttachment(new File([new Uint8Array(decoded.bytes)], file.name, { type: decoded.mime }));
                                    setPreviewFile({ name: file.name, content: res.content, source: file.chatTitle });
                                    return;
                                  }
                                } catch {}
                                setPreviewFile({ name: file.name, content: file.content || "(бинарный файл — скачайте для просмотра)", source: file.chatTitle });
                              })();
                            }
                          }
                        }}
                        className={`mb-3 flex h-12 w-full items-center gap-3 rounded-lg bg-surface-elevated/80 px-3 py-2 border border-border/60 ${file.content !== undefined || file.dataUrl ? "cursor-pointer hover:border-brand/40 transition-colors" : ""}`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand/12 text-brand">
                          {file.type === "artifact" ? <Code2 className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-foreground">{file.snippet || file.name}</div>
                          <div className="text-[11px] text-muted-foreground">{typeLabel}</div>
                        </div>
                      </div>
                    )}

                    <div className="min-w-0">
                      {isRenaming ? (
                        <div className="flex items-center gap-1">
                          <input
                            autoFocus
                            value={renamingFileName}
                            onChange={(e) => setRenamingFileName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void commitInlineRename(file, renamingFileName);
                              if (e.key === "Escape") setRenamingFileId(null);
                            }}
                            className="flex-1 min-w-0 rounded-md border border-brand/60 bg-background px-2 py-1 text-xs font-medium text-foreground outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void commitInlineRename(file, renamingFileName)}
                            className="rounded-md bg-brand p-1 text-white hover:opacity-90 cursor-pointer"
                            title={t("Save")}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingFileId(null)}
                            className="rounded-md border border-border p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                            title={t("Cancel")}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="truncate text-[13px] font-semibold text-foreground leading-snug" title={file.name}>
                          {file.name}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground truncate" title={file.chatTitle}>
                        <span className="shrink-0 font-medium text-foreground/70">{typeLabel}</span>
                        <span>·</span>
                        <span className="truncate">{file.chatTitle}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2.5">
                    {file.source === "flow" || (file.type !== "image" && (file.content || file.dataUrl)) ? (
                      <button
                        onClick={() => {
                          const rawSrc = file.content && !file.content.startsWith("data:") && !file.content.startsWith("PK\u0003\u0004")
                            ? file.content
                            : "";
                          if (rawSrc || !file.dataUrl) {
                            setPreviewFile({ name: file.name, content: rawSrc || "", source: file.chatTitle });
                            return;
                          }
                          setPreviewFile({ name: file.name, content: "Извлечение текста документа...", source: file.chatTitle });
                          void (async () => {
                            try {
                              const { decodeBase64DataUrlToBytes, isRichDocumentExtension } = await import("@/lib/word-parser");
                              const decoded = decodeBase64DataUrlToBytes(file.dataUrl || "");
                              if (decoded && (isRichDocumentExtension(file.name) || file.name.toLowerCase().endsWith(".pdf"))) {
                                const { parseAttachment } = await import("@/lib/file-parsers");
                                const res = await parseAttachment(new File([new Uint8Array(decoded.bytes)], file.name, { type: decoded.mime }));
                                setPreviewFile({ name: file.name, content: res.content, source: file.chatTitle });
                                return;
                              }
                            } catch {}
                            setPreviewFile({ name: file.name, content: file.content || "(бинарный файл — скачайте для просмотра)", source: file.chatTitle });
                          })();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                        title={t("Open file contents")}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{t("Open")}</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => onOpenChat(file.chatId)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                        title={t("Go to chat with this file")}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{t("Go to chat")}</span>
                      </button>
                    )}
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleDownload(file)}
                        className="rounded-lg border border-transparent hover:border-border/70 hover:bg-surface-elevated p-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        title={t("Download file")}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => startInlineRename(file)}
                        className="rounded-lg border border-transparent hover:border-border/70 hover:bg-surface-elevated p-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        title={t("Rename")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(file)}
                        className="rounded-lg border border-transparent hover:border-destructive/30 hover:bg-destructive/10 p-1.5 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                        title={t("Delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      ) : !openProject ? (
        <div>
          <div className="mb-4 flex flex-col gap-2 rounded-xl border border-border/80 bg-surface/60 p-3 sm:flex-row">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleCreate(); }}
              placeholder={t("New project name")}
              className="flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground/60"
            />
            <button
              onClick={() => void handleCreate()}
              disabled={creating || !newName.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-[var(--brand)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> {t("Create project")}
            </button>
          </div>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 px-4 py-10 text-center">
              <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border border-border/70 text-muted-foreground">
                <Library className="h-4 w-4" />
              </div>
              <div className="mt-3 text-sm font-medium">{t("No projects yet")}</div>
              <p className="mt-1 text-[12px] text-muted-foreground">{t("Create a project to group chats and artifacts.")}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {projects.map((p) => {
                const count = chats.filter((c) => c.project_id === p.id).length;
                const isEditing = editingId === p.id;
                return (
                  <div key={p.id} className="glass-card group flex items-center justify-between rounded-xl border border-border/80 bg-surface/50 p-4 transition-colors hover:border-brand/40">
                    <button
                      onClick={() => setOpenProjectId(p.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={editName}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditName(e.target.value)}
                          onBlur={() => { void onRenameProject(p.id, editName); setEditingId(null); }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { void onRenameProject(p.id, editName); setEditingId(null); }
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          className="w-full bg-transparent text-sm font-medium outline-none border-b border-brand/50"
                        />
                      ) : (
                        <div className="truncate text-sm font-medium">{p.name}</div>
                      )}
                      <div className="mt-0.5 text-[11px] text-muted-foreground">{count} {t("chats")}</div>
                    </button>
                    <div className="ml-3 flex items-center gap-1.5 transition-opacity">
                      <button
                        onClick={(e) => { e.stopPropagation(); setEditingId(p.id); setEditName(p.name); }}
                        className="glass-button p-1.5 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                        title={t("Rename")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onRequestConfirm) {
                            onRequestConfirm({
                              title: t("Delete project"),
                              itemLabel: p.name,
                              description: t("Chats inside this project will stay available in Recent."),
                              confirmLabel: t("Delete"),
                              cancelLabel: t("Cancel"),
                              variant: "danger",
                              onConfirm: () => onDeleteProject(p.id),
                            });
                          } else {
                            void onDeleteProject(p.id);
                          }
                        }}
                        className="glass-button p-1.5 rounded-lg text-muted-foreground hover:text-brand cursor-pointer"
                        title={t("Delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div>
          <button
            onClick={() => { setOpenProjectId(null); setAddOpen(false); }}
            className="glass-button mb-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            ← {t("All projects")}
          </button>
          <div className="glass-card mb-4 rounded-xl border border-border/80 bg-surface/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("Project")}</div>
                <div className="mt-0.5 truncate text-lg font-semibold">{openProject.name}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => onCreateEngineChatInProject(openProject.id)}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--brand-border)] bg-[var(--brand-soft)] hover:brightness-110 px-3 py-1.5 text-xs font-semibold text-[var(--brand)] transition-colors shadow-sm cursor-pointer"
                  title={t("Create code and a Vercel project in Engine for this project")}
                >
                  <Cpu className="h-3.5 w-3.5" />
                  <span>+ {t("Engine chat")}</span>
                </button>
                <button
                  onClick={() => onCreateRegularChatInProject(openProject.id)}
                  className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/40 hover:text-brand cursor-pointer"
                  title={t("Create a regular conversation in this project")}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>+ {t("Chat")}</span>
                </button>
                <button
                  onClick={() => setAddOpen((v) => !v)}
                  className={`glass-button shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    addOpen ? "border-brand text-brand" : "hover:border-brand/40 hover:text-brand"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" /> {t("Add chat")}
                </button>
              </div>
            </div>
            {addOpen && (
              <div className="glass-card mt-3 rounded-lg border border-border/60 bg-background/60 p-2.5">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {t("Select a chat to add to the project")}
                  </span>
                  <span className="text-[11px] text-muted-foreground/80">
                    {t("Available:")} {unassignedChats.length}
                  </span>
                </div>
                {unassignedChats.length === 0 ? (
                  <div className="px-2 py-4 text-center text-[12px] text-muted-foreground">
                    {t("No unassigned chats.")}
                    <div className="mt-2.5 flex items-center justify-center gap-2">
                      <button
                        onClick={() => onCreateEngineChatInProject(openProject.id)}
                        className="text-xs text-[var(--brand)] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Cpu className="h-3 w-3" /> + {t("Create Engine chat")}
                      </button>
                      <span>•</span>
                      <button
                        onClick={() => onCreateRegularChatInProject(openProject.id)}
                        className="text-xs text-brand hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="h-3 w-3" /> + {t("Create regular chat")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                    {unassignedChats.map((c) => {
                      const isEngine = engineChatIds?.has(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() => { void onAssignChat(c.id, openProject.id); }}
                          className="glass-button flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-muted-foreground hover:text-foreground group cursor-pointer"
                        >
                          {isEngine ? (
                            <Cpu className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
                          ) : (
                            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate flex-1">{c.title || t("New chat")}</span>
                          {isEngine && (
                            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)]">
                              engine
                            </span>
                          )}
                          <Plus className="ml-2 h-3.5 w-3.5 text-brand opacity-0 group-hover:opacity-100 transition-opacity" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mb-2 flex items-center justify-between px-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("Chats")}</div>
            <div className="text-[10px] text-muted-foreground/70">{projectChats.length}</div>
          </div>
          {projectChats.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-[12px] text-muted-foreground">
              {t("No chats in this project yet.")}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {projectChats.map((c) => {
                const isEngine = engineChatIds?.has(c.id);
                return (
                  <div key={c.id} className="glass-card group flex items-center gap-2 rounded-lg border border-border/70 bg-surface/40 px-3 py-2">
                    {isEngine ? (
                      <Cpu className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
                    ) : (
                      <MessageSquare className="h-3.5 w-3.5 text-brand shrink-0" />
                    )}
                    <button
                      onClick={() => {
                        if (isEngine) {
                          onOpenEngineChat(c.id);
                        } else {
                          onOpenChat(c.id);
                        }
                      }}
                      className="min-w-0 flex-1 truncate text-left text-[13px] flex items-center gap-2 hover:underline cursor-pointer"
                    >
                      <span className="truncate">{c.title || t("New chat")}</span>
                      {isEngine && (
                        <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)]">
                          engine
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => { void onAssignChat(c.id, null); }}
                      className="glass-button opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-brand cursor-pointer"
                      title={t("Remove from project")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-6 mb-2 flex items-center justify-between px-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("Artifacts")}</div>
            <div className="text-[10px] text-muted-foreground/70">{artifacts.length}</div>
          </div>
          {artifacts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-[12px] text-muted-foreground">
              {t("Artifacts created in this project's chats will appear here.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {artifacts.map((a) => (
                <button
                  key={a.id + a.chatId}
                  onClick={() => onOpenChat(a.chatId)}
                  className="glass-card group flex items-center gap-3 rounded-lg border border-border/70 bg-surface/40 px-3 py-2.5 text-left transition-colors hover:border-brand/40"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
                    <FileCode className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{a.title}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">{a.language}</div>
                  </div>
                  <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-brand" />
                </button>
              ))}
            </div>
          )}
          <div className="mt-6 mb-2 flex items-center justify-between px-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("Flow files in project")}</div>
            <div className="text-[10px] text-muted-foreground/70">
              {allLibraryFiles.filter((f) => f.source === "flow" && f.projectId === openProject.id).length}
            </div>
          </div>
          {allLibraryFiles.filter((f) => f.source === "flow" && f.projectId === openProject.id).length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-[12px] text-muted-foreground">
              {t("Files created by the Flow agent for this project will appear here.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {allLibraryFiles
                .filter((f) => f.source === "flow" && f.projectId === openProject.id)
                .map((file) => (
                  <button
                    key={file.id}
                    onClick={() => setPreviewFile({ name: file.name, content: file.content || "", source: file.chatTitle })}
                    className="glass-card group flex items-center gap-3 rounded-lg border border-border/70 bg-surface/40 px-3 py-2.5 text-left transition-colors hover:border-brand/40 cursor-pointer"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{file.name}</div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">{file.chatTitle}</div>
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-brand" />
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
    </LockedShell>
  );
}

function SavedView({
  isAuthed,
  onRequireAuth,
  chats,
  onOpenChat,
  onUnsave,
  onOpenLibrary,
  onOpenLibraryPicker,
}: {
  isAuthed: boolean;
  onRequireAuth: () => void;
  chats: ChatRow[];
  onOpenChat: (id: string) => void;
  onUnsave: (id: string) => void;
  onOpenLibrary?: () => void;
  onOpenLibraryPicker?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const fmt = (iso: string) => {
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return t("just now");
    if (diff < 3600) return `${Math.floor(diff / 60)}${t("time.m")}`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}${t("time.h")}`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}${t("time.d")}`;
    return d.toLocaleDateString(localeFor(lang));
  };
  return (
    <LockedShell
      title={t("Saved")}
      description={t("Bookmarked chats — one click away. Save any chat from the sidebar bookmark icon.")}
      icon={Bookmark}
      isAuthed={isAuthed}
      onRequireAuth={onRequireAuth}
    >
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {onOpenLibraryPicker && (
          <button
            type="button"
            onClick={onOpenLibraryPicker}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/50 transition-colors cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-brand" />
            <span>{t("Use file from Library")}</span>
          </button>
        )}
        {onOpenLibrary && (
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <Library className="h-3.5 w-3.5" />
            <span>{t("Open Library")}</span>
          </button>
        )}
      </div>
      {chats.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/70 px-4 py-10 text-center">
          <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border border-border/70 text-muted-foreground">
            <Bookmark className="h-4 w-4" />
          </div>
          <div className="mt-3 text-sm font-medium">{t("Nothing saved yet")}</div>
          <p className="mt-1 text-[12px] text-muted-foreground">{t("Hover a chat in the sidebar and tap the bookmark to save it here.")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {chats.map((c) => (
            <div key={c.id} className="glass-card group flex items-center gap-3 rounded-xl border border-border/80 bg-surface/40 px-4 py-3 transition-colors hover:border-brand/40">
              <Bookmark className="h-4 w-4 text-brand shrink-0 fill-current" />
              <button onClick={() => onOpenChat(c.id)} className="min-w-0 flex-1 truncate text-left text-sm">
                {c.title || t("New chat")}
              </button>
              <span className="shrink-0 text-[11px] text-muted-foreground">{fmt(c.updated_at)}</span>
              <button
                onClick={() => onUnsave(c.id)}
                className="glass-button shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-brand opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                title={t("Remove from Saved")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </LockedShell>
  );
}

function DeployVercelModal({
  onClose,
  files,
  onDownloadZip,
  isZipping,
}: {
  onClose: () => void;
  files: Record<string, string>;
  onDownloadZip: () => void;
  isZipping: boolean;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const vercelJsonCode = files["vercel.json"] || `{\n  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]\n}`;

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(vercelJsonCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
    }
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/85 p-3 sm:p-5 backdrop-blur-md overflow-y-auto"
    >
      <div className="relative w-full max-w-xl max-h-[82vh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141416] p-4 sm:p-6 shadow-2xl text-zinc-900 dark:text-white my-auto">
        <button
          onClick={onClose}
          className="absolute right-3 top-3 sm:right-4 sm:top-4 rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer z-10"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-3 border-b border-zinc-200 dark:border-white/10 pb-3 shrink-0 pr-8">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black dark:bg-[var(--brand)] text-white shadow-md">
            <Rocket className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold tracking-tight">{t("Deploy to Vercel")}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t("Vercel Deployment Instructions")}</p>
          </div>
        </div>

        <div className="mt-3 space-y-4 text-xs leading-relaxed flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1">
          <div className="space-y-2">
            <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
              {t("Method 1: Deploy via Vercel CLI (Recommended)")}
            </div>
            <ol className="list-decimal pl-4 space-y-1.5 text-zinc-600 dark:text-zinc-300">
              <li>{t("Click the button below to download the source code archive (ZIP).")}</li>
              <li>{t("Extract the archive on your computer and open a terminal in that folder.")}</li>
              <li>
                {t("Run the deploy command:")}
                <code className="ml-1 rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[var(--brand)]">
                  npx vercel --prod
                </code>
              </li>
            </ol>
          </div>

          <div className="space-y-2 border-t border-zinc-200 dark:border-white/10 pt-3">
            <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
              {t("Method 2: Deploy via GitHub + Vercel")}
            </div>
            <ol className="list-decimal pl-4 space-y-1.5 text-zinc-600 dark:text-zinc-300">
              <li>{t("Upload the project source files to a new GitHub repository.")}</li>
              <li>{t("Go to")} <a href="https://vercel.com/new" target="_blank" rel="noreferrer" className="text-[var(--brand)] underline font-medium">vercel.com/new</a> {t("and import your repository.")}</li>
              <li>{t("Vercel will automatically build and deploy your project with a permanent URL!")}</li>
            </ol>
          </div>

          <div className="space-y-2 border-t border-zinc-200 dark:border-white/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{t("Vercel Configuration")} (vercel.json)</span>
              <button
                onClick={copyConfig}
                className="flex items-center gap-1 text-[11px] font-medium text-[var(--brand)] hover:underline cursor-pointer"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t("Copied") : t("Copy vercel.json")}</span>
              </button>
            </div>
            <pre className="rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-zinc-900 p-3 font-mono text-[11px] text-zinc-800 dark:text-zinc-200 overflow-x-auto">
              {vercelJsonCode}
            </pre>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 sm:gap-3 border-t border-zinc-200 dark:border-white/10 pt-3 shrink-0">
          <button
            onClick={onClose}
            className="rounded-xl border border-zinc-200 dark:border-white/10 px-4 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {t("Cancel")}
          </button>
          <button
            onClick={onDownloadZip}
            disabled={isZipping}
            className="flex items-center gap-2 rounded-xl bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 px-4 py-2 text-xs font-bold text-white transition-all shadow-md cursor-pointer disabled:opacity-50"
          >
            {isZipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span>{t("Download ZIP for Vercel")}</span>
          </button>
        </div>
      </div>
    </motion.div>,
    document.body
  );
}

const INITIAL_ENGINE_FILES: Record<string, string> = {
  "src/App.tsx": `import React from 'react';

export default function App() {
  return (
    <div style={{ padding: '2rem', fontFamily: 'sans-serif', background: '#09090b', color: '#f4f4f5', minHeight: '100vh' }}>
      <h1 style={{ color: '#ef4444', fontSize: '2.25rem', fontWeight: 800, margin: 0 }}>IGseek Engine Studio ✦</h1>
      <p style={{ color: '#a1a1aa', marginTop: '0.5rem' }}>Ready-to-deploy web app for Vercel</p>

      <div style={{ marginTop: '2rem', padding: '1.5rem', background: '#18181b', borderRadius: '1rem', border: '1px solid #27272a' }}>
        <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#ffffff' }}>App Studio</h3>
        <p style={{ color: '#71717a', fontSize: '0.875rem', marginTop: '0.5rem' }}>
          Describe your task in chat or edit files in the Files tab, then click Deploy!
        </p>
      </div>
    </div>
  );
}`,
  "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>IGseek Vercel App</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body style="margin:0;padding:0;background:#09090b;color:#fff;">
  <div id="root"></div>
</body>
</html>`,
  "styles.css": `body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background-color: #09090b;
  color: #ffffff;
}`,
  "package.json": `{
  "name": "igseek-vercel-app",
  "version": "1.0.0",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  }
}`,
  "vercel.json": `{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}`,
  "README.md": `# IGseek Engine Vercel App

Project generated in IGseek Code Engine.

## Vercel Deployment Instructions

1. Download the project .zip archive.
2. Open a terminal in the project folder and run:
   \`\`\`bash
   npm i -g vercel
   vercel --prod
   \`\`\`
3. Done! Your app is live.`
};

const INITIAL_ENGINE_MESSAGES: Array<{ id: string; role: "user" | "assistant"; content: string; filesUpdated?: string[] }> = [
  {
    id: "init",
    role: "assistant",
    content: "Hi! I'm IGseek Code Engine. Describe your project — I'll generate a ready-to-deploy Vercel build and place the source files in the **Files** tab.",
  },
];

function EngineView({
  cloudUid,
  usageUid = "guest",
  model = "instinct",
  agent = "universal",
  activeChatId,
  onActiveChatChange,
  onGeneratingChange,
  onSaveEngineChat,
  projects = [],
  chats = [],
  onCreateProject,
  onAssignChat,
  onNavigateToLibrary,
  onOpenLibraryPicker,
  onRequestConfirm,
}: {
  cloudUid?: string | null;
  usageUid?: string;
  model?: ModelId;
  agent?: AgentId;
  activeChatId?: string | null;
  onActiveChatChange?: (id: string | null) => void;
  onGeneratingChange?: (id: string, isGenerating: boolean) => void;
  onSaveEngineChat?: (
    id: string,
    title: string,
    userText: string,
    asstText: string,
    currentFiles: Record<string, string>,
    currentMessages: any[],
    targetProjectId?: string | null
  ) => void;
  projects?: ProjectRow[];
  chats?: ChatRow[];
  onCreateProject?: (name: string) => Promise<ProjectRow | null>;
  onAssignChat?: (chatId: string, projectId: string | null) => Promise<void>;
  onNavigateToLibrary?: () => void;
  onOpenLibraryPicker?: (handler: (item: UnifiedLibraryItem & { resolvedDataUrl?: string }) => void) => void;
  onRequestConfirm?: (cfg: ConfirmDialogConfig) => void;
}) {
  const t = useT();
  const lang = useLang();
  const { usage: promptUsage, limits: promptLimits } = usePromptLimits(usageUid);
  const engineUsed = promptUsage.engine;
  const engineLimit = promptLimits.engine;
  const engineExhausted = engineUsed >= engineLimit;
  const [hasStarted, setHasStarted] = useState(false);
  const [engineTab, setEngineTab] = useState<"chat" | "preview" | "files">("chat");
  const [activeFile, setActiveFile] = useState("src/App.tsx");
  const [prompt, setPrompt] = useState("");
  const engineStartComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const engineActiveComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const syncEngineStartHeight = useAutoResizeTextarea(engineStartComposerRef, prompt, {
    maxViewportFraction: null,
    deps: [!hasStarted],
  });
  const syncEngineActiveHeight = useAutoResizeTextarea(engineActiveComposerRef, prompt, {
    maxViewportFraction: 0.5,
    deps: [hasStarted, engineTab],
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [reasoning, setReasoning] = useState(false);
  const engineVoice = useVoiceInput({
    value: prompt,
    onChange: setPrompt,
    locale: localeFor(lang),
    t,
  });
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [newFileName, setNewFileName] = useState("");
  const [isAddingFile, setIsAddingFile] = useState(false);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [editingEngineMsgId, setEditingEngineMsgId] = useState<string | null>(null);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [isCreatingProject, setIsCreatingProject] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeEngineReceiptRef = useRef<PromptReceipt | null>(null);
  const activeEngineJobsRef = useRef<Map<string, { controller: AbortController; receipt: PromptReceipt | null }>>(new Map());
  const activeChatIdRef = useRef<string | null>(activeChatId ?? null);
  const cloudSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    activeChatIdRef.current = activeChatId ?? null;
  }, [activeChatId]);

  const stopGenerating = () => {
    const job = activeChatId ? activeEngineJobsRef.current.get(activeChatId) : undefined;
    const receipt = job?.receipt ?? activeEngineReceiptRef.current;
    if (isWithinCancelRefundWindow(receipt) && refundPrompt(receipt)) {
      toast.info(t("Request cancelled within 5s — prompt refunded."));
    }
    if (activeEngineReceiptRef.current === receipt) {
      activeEngineReceiptRef.current = null;
    }
    if (activeChatId && job) {
      job.controller.abort();
      activeEngineJobsRef.current.delete(activeChatId);
      onGeneratingChange?.(activeChatId, false);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  const handleStartNewChat = () => {
    setHasStarted(false);
    setPrompt("");
    setFiles(INITIAL_ENGINE_FILES);
    setChatMessages(INITIAL_ENGINE_MESSAGES);
    setActiveFile("src/App.tsx");
    setEngineTab("chat");
    setSelectedProjectId(null);
    setIsGenerating(false);
    onActiveChatChange?.(null);
  };

  useEffect(() => {
    if (!activeChatId) {
      setSelectedProjectId(null);
      return;
    }
    const currentChatRow = chats.find((c) => c.id === activeChatId);
    if (currentChatRow) {
      setSelectedProjectId(currentChatRow.project_id);
    }
  }, [activeChatId, chats]);

  const handleSelectProject = async (projectId: string | null) => {
    setSelectedProjectId(projectId);
    setProjectMenuOpen(false);
    if (activeChatId) {
      await onAssignChat?.(activeChatId, projectId);
      if (cloudUid) {
        const title = chats.find((c) => c.id === activeChatId)?.title || t("Engine project");
        void saveCloudEngineProject(cloudUid, {
          id: activeChatId,
          title,
          projectId,
          activeFile,
          files,
          chatMessages,
        });
      }
    }
  };

  const handleCreateProjectInline = async () => {
    const trimmed = newProjectName.trim();
    if (!trimmed || isCreatingProject) return;
    setIsCreatingProject(true);
    try {
      const created = await onCreateProject?.(trimmed);
      if (created) {
        setSelectedProjectId(created.id);
        if (activeChatId) {
          await onAssignChat?.(activeChatId, created.id);
          if (cloudUid) {
            const title = chats.find((c) => c.id === activeChatId)?.title || t("Engine project");
            void saveCloudEngineProject(cloudUid, {
              id: activeChatId,
              title,
              projectId: created.id,
              activeFile,
              files,
              chatMessages,
            });
          }
        }
      }
      setNewProjectName("");
      setProjectMenuOpen(false);
    } finally {
      setIsCreatingProject(false);
    }
  };

  const [chatMessages, setChatMessages] = useState<Array<{ id: string; role: "user" | "assistant"; content: string; filesUpdated?: string[]; limitCooldown?: LimitCooldownPayload }>>(INITIAL_ENGINE_MESSAGES);

  const [files, setFiles] = useState<Record<string, string>>(INITIAL_ENGINE_FILES);

  const scheduleCloudEngineSave = (
    chatId: string,
    nextFiles: Record<string, string>,
    nextMessages: Array<{ id: string; role: "user" | "assistant"; content: string; filesUpdated?: string[]; limitCooldown?: LimitCooldownPayload }>,
    nextActiveFile: string,
    immediate = false
  ) => {
    if (!cloudUid || !chatId) return;
    const title = chats.find((c) => c.id === chatId)?.title || t("Engine project");
    const runSave = () => {
      void saveCloudEngineProject(cloudUid, {
        id: chatId,
        title,
        projectId: selectedProjectId,
        activeFile: nextActiveFile,
        files: nextFiles,
        chatMessages: nextMessages,
      });
    };
    if (cloudSaveTimerRef.current) {
      clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    if (immediate) {
      runSave();
    } else {
      cloudSaveTimerRef.current = setTimeout(runSave, 600);
    }
  };

  const updateEngineMessageContent = (msgId: string, nextContent: string) => {
    const targetMsg = chatMessages.find((m) => m.id === msgId);
    if (!targetMsg || targetMsg.role !== "user") return;
    const nextChatMsgs = chatMessages.map((m) =>
      m.id === msgId ? { ...m, content: nextContent } : m,
    );
    setChatMessages(nextChatMsgs);
    if (activeChatId) {
      const now = new Date().toISOString();
      try {
        const raw = window.localStorage.getItem(`igseek:engine_proj_${activeChatId}`);
        const parsed = raw ? JSON.parse(raw) : {};
        window.localStorage.setItem(
          `igseek:engine_proj_${activeChatId}`,
          JSON.stringify({ ...parsed, files, chatMessages: nextChatMsgs, activeFile, updatedAt: now }),
        );
      } catch {}
      const title =
        chats.find((c) => c.id === activeChatId)?.title || t("Engine project");
      onSaveEngineChat?.(
        activeChatId,
        title,
        nextContent,
        nextContent,
        files,
        nextChatMsgs,
        selectedProjectId,
      );
    }
    toast.success(t("Message text updated"));
  };

  useEffect(() => {
    if (!activeChatId) {
      setHasStarted(false);
      setFiles(INITIAL_ENGINE_FILES);
      setChatMessages(INITIAL_ENGINE_MESSAGES);
      setActiveFile("src/App.tsx");
      setIsGenerating(false);
      return;
    }
    const existingEngineJob = activeEngineJobsRef.current.get(activeChatId);
    if (existingEngineJob) {
      setIsGenerating(true);
      abortControllerRef.current = existingEngineJob.controller;
      activeEngineReceiptRef.current = existingEngineJob.receipt;
    } else {
      setIsGenerating(false);
      abortControllerRef.current = null;
      activeEngineReceiptRef.current = null;
    }
    let localParsed: any = null;
    try {
      const raw = window.localStorage.getItem(`igseek:engine_proj_${activeChatId}`);
      if (raw) {
        localParsed = JSON.parse(raw);
        if (localParsed.files && typeof localParsed.files === "object") {
          setFiles(localParsed.files);
        }
        if (localParsed.activeFile && typeof localParsed.activeFile === "string") {
          setActiveFile(localParsed.activeFile);
        }
        if (Array.isArray(localParsed.chatMessages) && localParsed.chatMessages.length > 0) {
          setChatMessages(localParsed.chatMessages);
          setHasStarted(true);
        }
      }
    } catch {}

    let cancelled = false;
    let unsubCloudEngine: (() => void) | null = null;
    let latestLocalTime = localParsed?.updatedAt ? new Date(localParsed.updatedAt).getTime() : 0;

    const applyCloudEngineProject = (cloudProj: Awaited<ReturnType<typeof loadCloudEngineProject>>) => {
      if (cancelled || !cloudProj || activeChatIdRef.current !== activeChatId) return;
      if (activeEngineJobsRef.current.has(activeChatId)) return;
      const cloudTime = cloudProj.updatedAt ? new Date(cloudProj.updatedAt).getTime() : 0;
      if (!latestLocalTime || cloudTime > latestLocalTime) {
        latestLocalTime = cloudTime || Date.now();
        if (cloudProj.files && Object.keys(cloudProj.files).length > 0) {
          setFiles(cloudProj.files);
          if (cloudProj.activeFile && cloudProj.files[cloudProj.activeFile] !== undefined) {
            setActiveFile(cloudProj.activeFile);
          } else {
            const firstKey = Object.keys(cloudProj.files)[0];
            if (firstKey) setActiveFile(firstKey);
          }
        }
        if (Array.isArray(cloudProj.chatMessages) && cloudProj.chatMessages.length > 0) {
          setChatMessages(cloudProj.chatMessages);
          setHasStarted(true);
        }
        if (cloudProj.projectId !== undefined) {
          setSelectedProjectId(cloudProj.projectId);
        }
        try {
          window.localStorage.setItem(
            `igseek:engine_proj_${activeChatId}`,
            JSON.stringify({
              files: cloudProj.files,
              chatMessages: cloudProj.chatMessages,
              activeFile: cloudProj.activeFile,
              title: cloudProj.title,
              projectId: cloudProj.projectId ?? null,
              updatedAt: cloudProj.updatedAt,
            })
          );
        } catch {}
      }
    };

    if (cloudUid) {
      void loadCloudEngineProject(cloudUid, activeChatId).then(applyCloudEngineProject);
      unsubCloudEngine = subscribeCloudEngineProject(cloudUid, activeChatId, applyCloudEngineProject);
    }
    return () => {
      cancelled = true;
      unsubCloudEngine?.();
    };
  }, [activeChatId, cloudUid]);

  useEffect(() => {
    if (engineTab === "chat" && hasStarted) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, engineTab, hasStarted, isGenerating]);

  const downloadProjectZip = async () => {
    setIsZipping(true);
    try {
      const JSZipModule = (await import("jszip")).default;
      const zip = new JSZipModule();
      for (const [path, content] of Object.entries(files)) {
        zip.file(path, content);
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "igseek-vercel-project.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("ZIP export failed"));
    } finally {
      setIsZipping(false);
    }
  };

  const handleAddNewFile = () => {
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    if (files[trimmed]) {
      toast.error(t("A file with this name already exists!"));
      return;
    }
    const updated = { ...files, [trimmed]: "// New file\n" };
    setFiles(updated);
    setActiveFile(trimmed);
    setNewFileName("");
    setIsAddingFile(false);
    if (activeChatId) {
      const now = new Date().toISOString();
      try {
        const raw = window.localStorage.getItem(`igseek:engine_proj_${activeChatId}`);
        const parsed = raw ? JSON.parse(raw) : {};
        window.localStorage.setItem(
          `igseek:engine_proj_${activeChatId}`,
          JSON.stringify({ ...parsed, files: updated, activeFile: trimmed, updatedAt: now })
        );
      } catch {}
      scheduleCloudEngineSave(activeChatId, updated, chatMessages, trimmed, true);
    }
  };

  const handleDeleteFile = (fileName: string) => {
    if (Object.keys(files).length <= 1) {
      toast.error(t("Cannot delete the only project file!"));
      return;
    }
    const doRemoveFile = () => {
      const next = { ...files };
      delete next[fileName];
      setFiles(next);
      const remaining = Object.keys(next);
      const nextActive = remaining.length ? remaining[0] : activeFile;
      if (remaining.length) setActiveFile(nextActive);
      if (activeChatId) {
        const now = new Date().toISOString();
        try {
          const raw = window.localStorage.getItem(`igseek:engine_proj_${activeChatId}`);
          const parsed = raw ? JSON.parse(raw) : {};
          window.localStorage.setItem(
            `igseek:engine_proj_${activeChatId}`,
            JSON.stringify({ ...parsed, files: next, activeFile: nextActive, updatedAt: now })
          );
        } catch {}
        scheduleCloudEngineSave(activeChatId, next, chatMessages, nextActive, true);
      }
    };
    if (onRequestConfirm) {
      onRequestConfirm({
        title: t("Delete file"),
        itemLabel: fileName,
        confirmLabel: t("Delete"),
        cancelLabel: t("Cancel"),
        variant: "danger",
        onConfirm: doRemoveFile,
      });
    } else {
      doRemoveFile();
    }
  };

  const generateWithAI = async (customPrompt?: string) => {
    const targetPrompt = (customPrompt ?? prompt).trim();
    if (!targetPrompt || isGenerating) return;
    if (!canUsePrompt("engine", usageUid)) {
      const resetAt = ensureScopeResetTimestamp("engine", usageUid);
      const userMsgId = `user-${Date.now()}`;
      const limitMsgId = `limit-${Date.now()}`;
      setHasStarted(true);
      setEngineTab("chat");
      setChatMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user" as const, content: targetPrompt },
        {
          id: limitMsgId,
          role: "assistant" as const,
          content: "",
          limitCooldown: {
            scope: "engine",
            used: engineLimit,
            limit: engineLimit,
            resetAt,
          },
        },
      ]);
      if (!customPrompt) setPrompt("");
      return;
    }
    const { receipt } = consumePrompt("engine", usageUid);
    activeEngineReceiptRef.current = receipt;

    setHasStarted(true);
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMsgId = `user-${Date.now()}`;
    const newChatMsgs = [...chatMessages, { id: userMsgId, role: "user" as const, content: targetPrompt }];
    setChatMessages(newChatMsgs);
    setPrompt("");

    const currentChatId = activeChatId || `engine-${Date.now()}`;
    if (!activeChatId) {
      onActiveChatChange?.(currentChatId);
      activeChatIdRef.current = currentChatId;
    }
    activeEngineJobsRef.current.set(currentChatId, { controller, receipt });
    onGeneratingChange?.(currentChatId, true);

    try {
      const systemInstruction = `You are an expert AI Code Engine in IGseek. Your task is to generate a complete React app ready for Vercel.
Respond to the user in their language, keep chat explanations concise, and follow these strict rules:
1. Do NOT paste huge source files directly into regular prose in chat!
2. Keep chat text to a short summary explaining what was built or updated.
3. Put each file's code in special fenced blocks with the file path in the info string, for example:
\`\`\`file:src/App.tsx
import React from 'react';
export default function App() { ... }
\`\`\`
or
\`\`\`file:styles.css
/* CSS code */
\`\`\`
or
\`\`\`file:vercel.json
{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }
\`\`\`
Engine Studio automatically parses these blocks and writes files directly into the project workspace.`;

      const withQuickTimeout = <T,>(promise: PromiseLike<T>, ms: number, fallback: T): Promise<T> =>
        Promise.race([
          Promise.resolve(promise),
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
        ]);

      const sessionRes = await withQuickTimeout(
        supabase.auth.getSession(),
        450,
        { data: { session: null }, error: null } as any,
      );
      const unifiedLibItems = collectLocalUnifiedLibrary({ userId: cloudUid || usageUid, chats, projects });
      const accessToken = sessionRes?.data?.session?.access_token;

      const subProof = getStoredSubscriptionProof(cloudUid || usageUid);
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: systemInstruction },
            ...newChatMsgs.filter((m) => !m.limitCooldown).map((m) => ({ role: m.role, content: m.content })),
          ],
          reasoning,
          model,
          agent,
          workspace: "engine",
          libraryFiles: buildChatLibraryPayload(unifiedLibItems, {
            metadataOnly: !/(library|библиотек|файл|документ|отч[её]т|импорт|используй.*файл)/i.test(
              newChatMsgs[newChatMsgs.length - 1]?.content ?? "",
            ),
          }),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        let serverDetail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.error) serverDetail = String(errJson.error);
        } catch {}
        toast.error(`${t("AI Engine request failed:")} ${serverDetail}`);
        throw new Error(serverDetail);
      }
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("text/event-stream")) {
        toast.error(t("Server did not return an event stream. Check /api/chat deployment."));
        throw new Error("Non-SSE response from /api/chat");
      }

      const streamingMsgId = `assistant-${Date.now()}`;
      let fullText = "";
      let reasoningText = "";
      let lastLivePushAt = 0;

      const formatStreamingPreview = (rawText: string, rawReasoning: string) => {
        const cleaned = rawText
          .replace(/```file:[^\n]*\n[\s\S]*?(?:```|$)/g, (block) => {
            const pathMatch = /^```file:([^\n]+)/.exec(block);
            const fname = pathMatch?.[1]?.trim() || "file";
            return block.endsWith("```") ? `\n✓ \`${fname}\`\n` : `\n⏳ \`${fname}\`…\n`;
          })
          .trim();
        if (cleaned) return cleaned;
        if (rawReasoning.trim()) {
          return `_${rawReasoning.trim().slice(-240)}_`;
        }
        return "⏳ " + t("Generating Vercel project…");
      };

      const pushStreamingBubble = (force = false) => {
        const now = Date.now();
        if (!force && now - lastLivePushAt < 90) return;
        lastLivePushAt = now;
        if (activeChatIdRef.current !== currentChatId) return;
        const previewContent = formatStreamingPreview(fullText, reasoningText);
        setChatMessages([
          ...newChatMsgs,
          {
            id: streamingMsgId,
            role: "assistant" as const,
            content: previewContent,
          },
        ]);
      };

      pushStreamingBubble(true);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = "";
      let currentEvent = "delta";
      let streamDone = false;
      const ENGINE_STREAM_STALL_MS = 45_000;

      while (!streamDone) {
        let engineStallTimer: ReturnType<typeof setTimeout> | null = null;
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_resolve, reject) => {
            engineStallTimer = setTimeout(() => {
              controller.abort();
              reject(new Error(t("Server response timed out. Please try again.")));
            }, ENGINE_STREAM_STALL_MS);
          }),
        ]).finally(() => {
          if (engineStallTimer) clearTimeout(engineStallTimer);
        });
        if (done) {
          streamDone = true;
          sseBuffer += decoder.decode();
        } else {
          sseBuffer += decoder.decode(value, { stream: true });
        }
        sseBuffer = sseBuffer.replace(/\r\n/g, "\n");
        const parts = sseBuffer.split("\n\n");
        sseBuffer = streamDone ? "" : (parts.pop() ?? "");
        if (streamDone && sseBuffer.trim()) {
          parts.push(sseBuffer);
          sseBuffer = "";
        }
        for (const chunk of parts) {
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              const raw = line.slice(5).trim();
              if (currentEvent === "delta") {
                try {
                  fullText += JSON.parse(raw) as string;
                  pushStreamingBubble(false);
                } catch {}
              } else if (currentEvent === "reasoning") {
                try {
                  reasoningText += JSON.parse(raw) as string;
                  pushStreamingBubble(false);
                } catch {}
              } else if (currentEvent === "error") {
                if (!fullText.trim()) {
                  let errMsg = "IGseek Engine stream error";
                  try {
                    const parsedErr = JSON.parse(raw);
                    if (typeof parsedErr === "string" && parsedErr.trim()) errMsg = parsedErr.trim();
                  } catch {
                    if (raw) errMsg = raw;
                  }
                  throw new Error(sanitizeErrorForUser(errMsg, "IGseek Engine stream error"));
                }
              }
            }
          }
        }
      }

      if (!fullText.trim()) {
        throw new Error(t("Failed to get a response from the server. Please try again."));
      }

      const fileRegex = /```file:(.+?)\n([\s\S]*?)```/g;
      const updatedFilesList: string[] = [];
      const newFilesMap: Record<string, string> = {};
      let match;

      while ((match = fileRegex.exec(fullText)) !== null) {
        const filePath = match[1].trim();
        const fileContent = match[2].trim();
        if (filePath && fileContent) {
          newFilesMap[filePath] = fileContent;
          updatedFilesList.push(filePath);
        }
      }

      if (!updatedFilesList.length) {
        const tsxMatch = /```(?:tsx|jsx|html)?\s*([\s\S]*?)```/.exec(fullText);
        if (tsxMatch && tsxMatch[1]) {
          newFilesMap["src/App.tsx"] = tsxMatch[1].trim();
          updatedFilesList.push("src/App.tsx");
        }
      }

      const nextFiles = { ...files, ...newFilesMap };

      let cleanText = fullText.replace(/```file:[\s\S]*?```/g, "").trim();
      if (!cleanText) {
        cleanText = "✅ " + t("Code generated successfully! Updated files available in Files tab.");
      }

      const nextChatMsgs = [
        ...newChatMsgs,
        {
          id: streamingMsgId,
          role: "assistant" as const,
          content: cleanText,
          filesUpdated: updatedFilesList.length ? updatedFilesList : undefined,
        },
      ];

      const projectTitle = targetPrompt.length > 35 ? targetPrompt.slice(0, 35) + "…" : targetPrompt;
      try {
        window.localStorage.setItem(
          `igseek:engine_proj_${currentChatId}`,
          JSON.stringify({ files: nextFiles, chatMessages: nextChatMsgs, title: projectTitle })
        );
      } catch {}

      onSaveEngineChat?.(
        currentChatId,
        projectTitle,
        targetPrompt,
        cleanText,
        nextFiles,
        nextChatMsgs,
        selectedProjectId
      );

      if (activeChatIdRef.current === currentChatId) {
        setFiles(nextFiles);
        setChatMessages(nextChatMsgs);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        if (activeChatIdRef.current === currentChatId) {
          setChatMessages([
            ...newChatMsgs,
            {
              id: `stop-${Date.now()}`,
              role: "assistant",
              content: "⏹ " + t("Generation stopped by user."),
            },
          ]);
        }
      } else {
        const cleanErr = err?.message ? sanitizeErrorForUser(err.message, "") : "";
        const detail = cleanErr ? `: ${cleanErr}` : "";
        if (activeChatIdRef.current === currentChatId) {
          setChatMessages([
            ...newChatMsgs,
            {
              id: `err-${Date.now()}`,
              role: "assistant",
              content: `⚠️ ${t("An error occurred during generation. Please try again.")}${detail}`,
            },
          ]);
        }
      }
    } finally {
      activeEngineJobsRef.current.delete(currentChatId);
      onGeneratingChange?.(currentChatId, false);
      if (activeEngineReceiptRef.current === receipt) {
        activeEngineReceiptRef.current = null;
      }
      if (activeChatIdRef.current === currentChatId) {
        abortControllerRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  const previewHtml = useMemo(() => {
    const appCode = files["src/App.tsx"] || "";
    const css = files["styles.css"] || "";
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      background: #09090b;
      color: #fff;
    }
    ${css}
  </style>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/react@18/umd/react.development.js"></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel">
    try {
      ${appCode.replace(/import\s+.*?from\s+['"].*?['"];?/g, "")}
      if (typeof App !== 'undefined') {
        ReactDOM.createRoot(document.getElementById('root')).render(<App />);
      } else {
        document.getElementById('root').innerHTML = ${JSON.stringify(appCode)};
      }
    } catch (e) {
      document.getElementById('root').innerHTML = '<div style="padding:1rem;color:#ef4444;font-family:monospace;">Render Error: ' + e.message + '</div>';
    }
  </script>
</body>
</html>`;
  }, [files]);

  const renderProjectSelector = () => {
    const currentProj = projects.find((p) => p.id === selectedProjectId);
    return (
      <div className="relative inline-block text-left">
        <button
          type="button"
          onClick={() => setProjectMenuOpen((v) => !v)}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
            currentProj
              ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand)] shadow-sm"
              : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          }`}
        >
          <Folder className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
          <span className="max-w-[140px] truncate">
            {currentProj ? currentProj.name : t("Add to project (Library)")}
          </span>
          <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
        </button>

        {projectMenuOpen && (
          <div className="absolute left-0 mt-2 w-64 rounded-2xl border border-zinc-200 dark:border-white/15 bg-white dark:bg-[#18181b] p-2.5 shadow-2xl z-50 text-zinc-900 dark:text-white backdrop-blur-xl">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 border-b border-zinc-100 dark:border-white/5 flex items-center justify-between">
              <span>{t("Projects (Library)")}</span>
              {onNavigateToLibrary && (
                <button
                  type="button"
                  onClick={() => { setProjectMenuOpen(false); onNavigateToLibrary(); }}
                  className="text-[var(--brand)] hover:underline cursor-pointer lowercase"
                >
                  {t("all projects →")}
                </button>
              )}
            </div>

            <div className="max-h-48 overflow-y-auto py-1 flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => void handleSelectProject(null)}
                className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                  !selectedProjectId
                    ? "bg-zinc-100 dark:bg-white/10 font-semibold text-zinc-900 dark:text-white"
                    : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/5"
                }`}
              >
                <span>{t("No project")}</span>
                {!selectedProjectId && <Check className="h-3 w-3 text-[var(--brand)]" />}
              </button>

              {projects.map((p) => {
                const isSelected = p.id === selectedProjectId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleSelectProject(p.id)}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand)]"
                        : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/5"
                    }`}
                  >
                    <span className="truncate flex-1 pr-2">{p.name}</span>
                    {isSelected && <Check className="h-3 w-3 text-[var(--brand)] shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 mt-1 border-t border-zinc-100 dark:border-white/5">
              <div className="flex items-center gap-1.5">
                <input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateProjectInline();
                    }
                  }}
                  placeholder={t("New project…")}
                  className="flex-1 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-800 px-2.5 py-1 text-xs outline-none focus:border-[var(--brand)]"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateProjectInline()}
                  disabled={!newProjectName.trim() || isCreatingProject}
                  className="rounded-xl bg-black dark:bg-[var(--brand)] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                >
                  {isCreatingProject ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 max-w-5xl mx-auto px-1 sm:px-2 w-full">
      <AnimatePresence>
        {deployModalOpen && (
          <DeployVercelModal
            onClose={() => setDeployModalOpen(false)}
            files={files}
            onDownloadZip={() => void downloadProjectZip()}
            isZipping={isZipping}
          />
        )}
      </AnimatePresence>
      {(() => {
        const editingEngineMsg = editingEngineMsgId
          ? chatMessages.find((m) => m.id === editingEngineMsgId) || null
          : null;
        const isEditingUserEngineMsg = editingEngineMsg?.role === "user";
        return (
          <>
            <LongTextModal
              isOpen={promptModalOpen}
              title={t("Prompt for Engine")}
              subtitle={t("Task draft")}
              initialText={prompt}
              onClose={() => setPromptModalOpen(false)}
              onSave={(next) => {
                setPrompt(next);
                toast.success(t("Prompt text updated"));
              }}
            />
            <LongTextModal
              isOpen={Boolean(editingEngineMsg)}
              title={
                isEditingUserEngineMsg
                  ? t("Engine prompt")
                  : t("Engine reply")
              }
              initialText={
                editingEngineMsg?.id === "init"
                  ? t(editingEngineMsg.content)
                  : editingEngineMsg?.content || ""
              }
              readOnly={!isEditingUserEngineMsg}
              onClose={() => setEditingEngineMsgId(null)}
              onSave={
                editingEngineMsg && isEditingUserEngineMsg
                  ? (next) => updateEngineMessageContent(editingEngineMsg.id, next)
                  : undefined
              }
            />
          </>
        );
      })()}

      {!hasStarted ? (
        <div className="space-y-6 w-full max-w-[720px] mx-auto px-2 pt-6 sm:pt-12 pb-8 max-h-[calc(100vh-100px)] md:max-h-[calc(100vh-110px)] overflow-y-auto">
          <div className="flex flex-col items-center text-center max-w-xl mx-auto space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-black/10 dark:border-white/10 bg-zinc-100 dark:bg-white/5 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-800 dark:text-zinc-200">
              <Sparkles className="h-3.5 w-3.5 text-black dark:text-[var(--brand)]" />
              IGseek Engine Studio
            </span>
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl text-foreground">
              <LetterReveal text="AI Code" delay={0.1} />{" "}
              <span className="text-black dark:text-[var(--brand)]"><LetterReveal text="Engine" delay={0.28} /></span>
            </h1>
            <p className="text-[14px] leading-relaxed text-muted-foreground">
              {t("Build interactive apps, components & dashboards directly in your browser.")}
            </p>
            <div className="pt-1 flex items-center justify-center">
              {renderProjectSelector()}
            </div>
          </div>

          <div className="mx-auto w-full">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void generateWithAI();
              }}
              className="igseek-chat-composer relative flex flex-col gap-3 rounded-[24px] border border-zinc-200/90 dark:border-white/12 bg-white dark:bg-[#141416]/95 p-4 shadow-[0_12px_36px_-12px_rgba(0,0,0,0.12)] dark:shadow-[0_16px_44px_-14px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-all focus-within:border-[var(--brand)]/55 focus-within:ring-2 focus-within:ring-[var(--brand)]/12 min-w-0 w-full overflow-hidden"
            >
              <textarea
                ref={engineStartComposerRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onInput={syncEngineStartHeight}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void generateWithAI();
                  }
                }}
                rows={2}
                placeholder={t("Build something with IGseek…")}
                className="w-full min-h-[54px] resize-none overflow-hidden bg-transparent px-1 py-1 text-[15px] leading-relaxed text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
              />

              {isLongTextOverLimit(prompt) && (
                <div className="flex justify-end">
                  <LongTextButton
                    onClick={() => setPromptModalOpen(true)}
                    linesCount={countTextLines(prompt)}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 py-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      const input = document.createElement("input");
                      input.type = "file";
                      input.onchange = async (e) => {
                        const file = (e.target as HTMLInputElement).files?.[0];
                        if (!file) return;
                        try {
                          const added = await addFileToUnifiedLibrary(file, { projectId: selectedProjectId, taskTitle: "Engine" });
                          if (added.content) {
                            setFiles((prev) => ({ ...prev, [added.name]: added.content! }));
                          }
                          setPrompt((prev) => `${prev ? `${prev}\n` : ""}[${t("File in Library")}: ${file.name}]${added.content ? `\n\`\`\`\n${added.content.slice(0, 6000)}\n\`\`\`` : ""}`);
                          toast.success(`${t("Added to Library:")} ${file.name}`);
                        } catch {
                          setPrompt((prev) => `${prev}\n[${t("File")}: ${file.name}]`);
                        }
                      };
                      input.click();
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                    title={t("Attach file")}
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>

                  {onOpenLibraryPicker && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenLibraryPicker((item) => {
                          if (item.content) {
                            setFiles((prev) => ({ ...prev, [item.name]: item.content! }));
                          }
                          setPrompt((prev) =>
                            `${prev ? `${prev}\n` : ""}[${t("File from Library")}: ${item.name}]${
                              item.content ? `\n\`\`\`\n${item.content.slice(0, 6000)}\n\`\`\`` : ""
                            }`,
                          );
                          toast.success(`${t("Imported from Library:")} ${item.name}`);
                        })
                      }
                      className="flex h-9 px-3 items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                      title={t("Select from Library")}
                    >
                      <BookOpen className="h-3.5 w-3.5 text-black dark:text-[var(--brand)]" />
                      <span className="hidden sm:inline">{t("Library")}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={engineVoice.toggle}
                    disabled={engineVoice.isTranscribing}
                    aria-pressed={engineVoice.isRecording}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
                      engineVoice.isRecording
                        ? "border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400 animate-pulse"
                        : engineVoice.isTranscribing
                          ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                          : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                    }`}
                    title={
                      engineVoice.isTranscribing
                        ? t("Transcribing…")
                        : engineVoice.isRecording
                          ? t("Stop recording")
                          : t("Voice")
                    }
                  >
                    {engineVoice.isTranscribing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : engineVoice.isRecording ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!reasoning && !isUserProStatus(usageUid)) {
                        toast.info(
                          lang === "ru"
                            ? "Глубокое мышление в Engine доступно в IGseek Pro"
                            : "Deep Reasoning in Engine is an IGseek Pro feature",
                        );
                        window.dispatchEvent(new CustomEvent("igseek:open-subscription"));
                        return;
                      }
                      setReasoning((v) => !v);
                    }}
                    aria-label={t("Thinking")}
                    title={t("Thinking")}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-medium transition-all cursor-pointer ${
                      reasoning
                        ? "border-zinc-900 dark:border-[var(--brand-border)] bg-zinc-900 dark:bg-[var(--brand-soft)] text-white dark:text-[var(--brand)] shadow-sm"
                        : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                    }`}
                  >
                    <Brain className="h-4 w-4 text-current dark:text-[var(--brand)]" />
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  {Number.isFinite(engineLimit) && (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-mono font-semibold ${
                        engineExhausted
                          ? "border-red-500/40 bg-red-500/10 text-red-500"
                          : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-muted-foreground"
                      }`}
                      title={t("Prompts used")}
                    >
                      {engineUsed}/{engineLimit}
                    </span>
                  )}

                {isGenerating ? (
                  <button
                    type="button"
                    onClick={stopGenerating}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 cursor-pointer"
                    title={t("Stop")}
                  >
                    <Square className="h-3 w-3" fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!prompt.trim()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                    title={t("Send")}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
                </div>
              </div>
            </form>

            <div className="fx-assemble fx-assemble--welcome mt-4 grid grid-cols-2 gap-2 sm:gap-2.5">
              {[
                {
                  title: t("SaaS Landing"),
                  prompt: "Create a modern dark-mode SaaS landing page with animated hero, features grid, pricing tier cards and CTA",
                  icon: Cpu,
                },
                {
                  title: t("E-commerce Dashboard"),
                  prompt: "Build an e-commerce dashboard with sales metric cards, revenue charts, recent orders table and status tags",
                  icon: BarChart3,
                },
                {
                  title: t("Mobile App UI"),
                  prompt: "Design a mobile fitness activity tracker UI with daily step goals progress ring, workout cards, and activity log",
                  icon: Terminal,
                },
                {
                  title: t("REST API Service"),
                  prompt: "Create an interactive REST API tester component with HTTP method dropdown and formatted JSON viewer",
                  icon: Code2,
                },
              ].map((item, idx) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void generateWithAI(item.prompt)}
                    className="ig-spot flex items-center gap-2.5 rounded-2xl border border-zinc-200 dark:border-white/10 bg-white hover:bg-zinc-50 dark:bg-[#141416]/90 dark:hover:bg-[#1c1c20] p-3 text-left shadow-sm transition-colors active:scale-[0.98] cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 dark:bg-white/5 text-black dark:text-[var(--brand)]">
                      <IconComp className="h-4 w-4" />
                    </span>
                    <span className="text-xs sm:text-sm font-medium text-zinc-800 dark:text-zinc-200 truncate">
                      {item.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1 h-full min-h-0 max-w-5xl mx-auto w-full gap-2 sm:gap-3 overflow-hidden pb-1">
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-white/10 pb-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleStartNewChat}
                className="flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/10 bg-zinc-100 hover:bg-zinc-200 dark:bg-white/5 dark:hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer shadow-sm"
                title={t("New chat")}
              >
                <Plus className="h-3.5 w-3.5 text-black dark:text-[var(--brand)]" />
                <span>{t("New chat")}</span>
              </button>
              {renderProjectSelector()}
            </div>

            <div className="flex items-center rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 p-1 text-xs font-medium">
              <button
                onClick={() => setEngineTab("chat")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition-all cursor-pointer ${
                  engineTab === "chat"
                    ? "bg-black dark:bg-white text-white dark:text-black font-semibold shadow-sm"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t("Chat")}</span>
              </button>

              <button
                onClick={() => setEngineTab("preview")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition-all cursor-pointer ${
                  engineTab === "preview"
                    ? "bg-black dark:bg-white text-white dark:text-black font-semibold shadow-sm"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t("Preview")}</span>
              </button>

              <button
                onClick={() => setEngineTab("files")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 transition-all cursor-pointer ${
                  engineTab === "files"
                    ? "bg-black dark:bg-white text-white dark:text-black font-semibold shadow-sm"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                <Folder className="h-3.5 w-3.5" />
                <span>{t("Files")} ({Object.keys(files).length})</span>
              </button>
            </div>

            <button
              onClick={() => setDeployModalOpen(true)}
              className="flex items-center gap-1.5 rounded-2xl bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 px-4 py-2 text-xs font-bold text-white transition-all shadow-md shadow-black/10 dark:shadow-[var(--brand-shadow)] active:scale-95 cursor-pointer"
            >
              <Rocket className="h-4 w-4" />
              <span>{t("Deploy")}</span>
            </button>
          </div>

          {engineTab === "chat" && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth flex flex-col gap-3 p-2 rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/50 dark:bg-zinc-900/40 shadow-inner">
                {chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                  >
                    {msg.limitCooldown ? (
                      <LimitCooldownCard
                        scope={msg.limitCooldown.scope}
                        used={msg.limitCooldown.used}
                        limit={msg.limitCooldown.limit}
                        resetAt={msg.limitCooldown.resetAt}
                      />
                    ) : (
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
                        msg.role === "user"
                          ? "bg-black text-white dark:bg-zinc-800 dark:text-white"
                          : "bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      <EngineMarkdown content={msg.id === "init" ? t(msg.content) : msg.content} />

                      {isLongTextOverLimit(msg.id === "init" ? t(msg.content) : msg.content) && (
                        <div className="mt-2.5 flex justify-end">
                          <LongTextButton
                            variant={msg.role === "user" ? "user-bubble" : "default"}
                            label={msg.role === "user" ? t("Full text & edit") : t("Full text")}
                            onClick={() => setEditingEngineMsgId(msg.id)}
                            linesCount={countTextLines(msg.id === "init" ? t(msg.content) : msg.content)}
                          />
                        </div>
                      )}

                      {msg.filesUpdated && msg.filesUpdated.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-zinc-200 dark:border-white/10 flex flex-col gap-2">
                          <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                            <Check className="h-3.5 w-3.5" />
                            <span>{t("Updated files:")} {msg.filesUpdated.join(", ")}</span>
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              onClick={() => setEngineTab("preview")}
                              className="flex items-center gap-1 rounded-lg bg-zinc-200 dark:bg-white/10 hover:bg-zinc-300 dark:hover:bg-white/20 px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                            >
                              <Play className="h-3 w-3" />
                              <span>{t("Launch Preview")}</span>
                            </button>
                            <button
                              onClick={() => setEngineTab("files")}
                              className="flex items-center gap-1 rounded-lg bg-zinc-200 dark:bg-white/10 hover:bg-zinc-300 dark:hover:bg-white/20 px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                            >
                              <Folder className="h-3 w-3" />
                              <span>{t("Files")}</span>
                            </button>
                            <button
                              onClick={() => setDeployModalOpen(true)}
                              className="flex items-center gap-1 rounded-lg bg-black dark:bg-[var(--brand)] text-white px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                            >
                              <Rocket className="h-3 w-3" />
                              <span>{t("Deploy")}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    )}
                  </div>
                ))}
                {isGenerating && (
                  <div className="flex items-center gap-2 text-xs text-zinc-500 p-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--brand)]" />
                    <span>{t("Generating Vercel project…")}</span>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {isLongTextOverLimit(prompt) && (
                <div className="shrink-0 flex justify-end">
                  <LongTextButton
                    onClick={() => setPromptModalOpen(true)}
                    linesCount={countTextLines(prompt)}
                  />
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void generateWithAI();
                }}
                className="igseek-chat-composer shrink-0 relative flex flex-col rounded-[26px] border border-zinc-200/90 dark:border-white/12 bg-white dark:bg-[#141416]/95 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.12)] backdrop-blur-xl transition-all focus-within:border-[var(--brand)]/55 focus-within:ring-2 focus-within:ring-[var(--brand)]/12 overflow-hidden min-w-0 w-full"
              >
                <textarea
                  ref={engineActiveComposerRef}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onInput={syncEngineActiveHeight}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void generateWithAI();
                    }
                  }}
                  rows={1}
                  placeholder={t("Describe project changes or improvements…")}
                  className="w-full min-h-[42px] max-h-[180px] resize-none bg-transparent px-3 pt-3 pb-1.5 text-sm leading-5 text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between px-3 pb-2 pt-1 border-t border-zinc-100 dark:border-white/5 gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 py-0.5">
                    {onOpenLibraryPicker && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLibraryPicker((item) => {
                            if (item.content) {
                              setFiles((prev) => ({ ...prev, [item.name]: item.content! }));
                            }
                            setPrompt((prev) =>
                              `${prev ? `${prev}\n` : ""}[${t("File from Library")}: ${item.name}]${
                                item.content ? `\n\`\`\`\n${item.content.slice(0, 6000)}\n\`\`\`` : ""
                              }`,
                            );
                            toast.success(`${t("Imported from Library:")} ${item.name}`);
                          })
                        }
                        title={t("Select from Library")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setReasoning((v) => !v)}
                      aria-label={t("Thinking")}
                      title={t("Thinking")}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                        reasoning
                          ? "border-zinc-900 dark:border-[var(--brand-border)] bg-zinc-900 dark:bg-[var(--brand-soft)] text-white dark:text-[var(--brand)] shadow-sm"
                          : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                      }`}
                    >
                      <Brain className="h-3.5 w-3.5 text-current dark:text-[var(--brand)]" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-auto">
                    {Number.isFinite(engineLimit) && (
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                          engineExhausted
                            ? "border-red-500/40 bg-red-500/10 text-red-500"
                            : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-muted-foreground"
                        }`}
                        title={t("Prompts used")}
                      >
                        {engineUsed}/{engineLimit}
                      </span>
                    )}
                    {isGenerating ? (
                      <button
                        type="button"
                        onClick={stopGenerating}
                        title={t("Stop")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 cursor-pointer"
                      >
                        <Square className="h-3 w-3" fill="currentColor" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!prompt.trim()}
                        title={t("Send")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white disabled:opacity-30 disabled:cursor-not-allowed active:scale-95 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          )}

          {engineTab === "preview" && (
            <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-xl overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900/80 px-4 py-2.5 gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {t("Live Preview")}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 p-0.5 text-xs">
                    <button
                      onClick={() => setPreviewDevice("desktop")}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                        previewDevice === "desktop" ? "bg-black dark:bg-white text-white dark:text-black font-semibold" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      <span>{t("Desktop")}</span>
                    </button>
                    <button
                      onClick={() => setPreviewDevice("mobile")}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                        previewDevice === "mobile" ? "bg-black dark:bg-white text-white dark:text-black font-semibold" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>{t("Mobile")}</span>
                    </button>
                  </div>

                  <button
                    onClick={() => setDeployModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl bg-black dark:bg-[var(--brand)] text-white px-3 py-1.5 text-xs font-semibold hover:bg-zinc-800 dark:hover:brightness-110 transition-colors cursor-pointer"
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    <span>{t("Deploy")}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 flex items-start justify-center bg-zinc-900 p-2 md:p-4 overflow-y-auto">
                <div
                  className={`transition-all duration-300 ${
                    previewDevice === "mobile"
                      ? "w-[375px] max-w-full h-[667px] max-h-full rounded-3xl border-4 border-zinc-800 shadow-2xl overflow-hidden shrink-0 my-auto"
                      : "w-full h-full min-h-[400px] rounded-xl border border-zinc-800 shadow-xl overflow-hidden"
                  }`}
                >
                  <iframe
                    title={t("Live preview")}
                    srcDoc={previewHtml}
                    className="h-full w-full bg-zinc-950 border-0"
                  />
                </div>
              </div>
            </div>
          )}

          {engineTab === "files" && (
            <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-4 rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-xl overflow-y-auto md:overflow-hidden">
              <div className="md:col-span-1 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900/50 p-3 flex flex-col gap-2 shrink-0 md:h-full md:overflow-hidden">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-white/10">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Folder className="h-3.5 w-3.5 text-[var(--brand)]" />
                    <span>{t("Project files")}</span>
                  </span>
                  <button
                    onClick={() => setIsAddingFile((v) => !v)}
                    className="p-1 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                    title={t("New File")}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {isAddingFile && (
                  <div className="flex items-center gap-1.5 p-1">
                    <input
                      autoFocus
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="src/Header.tsx"
                      className="w-full rounded-lg border border-zinc-300 dark:border-white/20 bg-white dark:bg-zinc-800 px-2 py-1 text-xs outline-none"
                      onKeyDown={(e) => { if (e.key === "Enter") handleAddNewFile(); }}
                    />
                    <button
                      onClick={handleAddNewFile}
                      className="rounded-lg bg-black dark:bg-[var(--brand)] px-2 py-1 text-xs text-white cursor-pointer"
                    >
                      {t("OK")}
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-1 overflow-y-auto max-h-40 md:max-h-none md:flex-1">
                  {Object.keys(files).map((filename) => {
                    const isActive = activeFile === filename;
                    return (
                      <div
                        key={filename}
                        onClick={() => setActiveFile(filename)}
                        className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                          isActive
                            ? "bg-black dark:bg-[var(--brand-soft)] text-white dark:text-[var(--brand)] font-semibold"
                            : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-white/5"
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate min-w-0">
                          <FileCode className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{filename}</span>
                        </div>

                        {isActive && Object.keys(files).length > 1 && (
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDeleteFile(filename); }}
                            className="p-1 text-zinc-400 hover:text-[var(--brand)] transition-colors"
                            title={t("Delete File")}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-zinc-200 dark:border-white/10 shrink-0">
                  <button
                    onClick={() => void downloadProjectZip()}
                    disabled={isZipping}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-zinc-100 dark:hover:bg-white/10 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
                  >
                    {isZipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    <span>{t("Export .zip Vercel")}</span>
                  </button>
                </div>
              </div>

              <div className="md:col-span-3 flex flex-col bg-zinc-950 text-zinc-100 flex-1 min-h-[360px] md:min-h-0 md:h-full">
                <div className="shrink-0 flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 bg-zinc-900/60 text-xs font-mono">
                  <span className="text-zinc-300 font-semibold flex items-center gap-2">
                    <FileCode className="h-3.5 w-3.5 text-[var(--brand)]" />
                    <span>{activeFile}</span>
                  </span>
                  <span className="text-zinc-500 text-[11px]">
                    {files[activeFile]?.length || 0} {t("chars")}
                  </span>
                </div>

                <div className="relative flex-1 p-2 min-h-0 overflow-hidden flex flex-col">
                  <textarea
                    value={files[activeFile] || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFiles((prev) => {
                        const updated = { ...prev, [activeFile]: val };
                        if (activeChatId) {
                          const now = new Date().toISOString();
                          try {
                            const raw = window.localStorage.getItem(`igseek:engine_proj_${activeChatId}`);
                            const parsed = raw ? JSON.parse(raw) : {};
                            window.localStorage.setItem(
                              `igseek:engine_proj_${activeChatId}`,
                              JSON.stringify({ ...parsed, files: updated, activeFile, updatedAt: now })
                            );
                          } catch {}
                          scheduleCloudEngineSave(activeChatId, updated, chatMessages, activeFile, false);
                        }
                        return updated;
                      });
                    }}
                    className="w-full flex-1 min-h-[300px] resize-none bg-transparent p-3 font-mono text-xs sm:text-sm leading-relaxed text-zinc-200 outline-none overflow-y-auto"
                    spellCheck={false}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function WaveView({
  onGoToChat,
  onOpenLibrary,
  nativeLayout = false,
  isVoiceRecording = false,
  isVoiceTranscribing = false,
  isSending = false,
  latestAssistant,
  replyPending = false,
  onReplyHandled,
  onToggleVoice,
}: {
  onGoToChat: () => void;
  onOpenLibrary?: () => void;
  nativeLayout?: boolean;
  isVoiceRecording?: boolean;
  isVoiceTranscribing?: boolean;
  isSending?: boolean;
  latestAssistant?: { id: string; content: string; role: string };
  replyPending?: boolean;
  onReplyHandled?: () => void;
  onToggleVoice?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const isEn = lang === "en";
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState(false);
  const speakResponse = (rawText: string) => {
    const text = cleanTextForSpeech(rawText);
    if (!text || typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSpeechError(true);
      return;
    }

    const speech = window.speechSynthesis;
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[а-яё]/i.test(text) ? "ru-RU" : "en-US";
    utterance.onstart = () => {
      setSpeechError(false);
      setIsSpeaking(true);
    };
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => {
      setIsSpeaking(false);
      setSpeechError(true);
    };
    speech.speak(utterance);
  };
  const stopResponseSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  useEffect(() => () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!replyPending || isSending || !latestAssistant?.content.trim()) return;
    onReplyHandled?.();
    speakResponse(latestAssistant.content);
  }, [replyPending, isSending, latestAssistant?.id, latestAssistant?.content]);

  const capabilities = [
    {
      icon: Mic,
      title: isEn ? "Voice input" : "Голосовой ввод",
      desc: isEn ? "Speak; the recording is transcribed before it is sent to Chat." : "Продиктуйте запрос: запись транскрибируется и отправляется в чат.",
    },
    {
      icon: Volume2,
      title: isEn ? "Spoken response" : "Озвученный ответ",
      desc: isEn ? "Completed Chat replies are read aloud with your browser's speech engine." : "Готовые ответы чата озвучивает встроенный голос браузера.",
    },
    {
      icon: AudioLines,
      title: isEn ? "Interrupt playback" : "Прервать озвучку",
      desc: isEn ? "Stop spoken playback at any time, then record another turn." : "Остановите озвучку в любой момент и запишите следующий запрос.",
    },
    {
      icon: Radio,
      title: isEn ? "Turn-based, not live" : "По очереди, не в реальном времени",
      desc: isEn ? "Wave uses separate recording, transcription, AI reply and playback steps; it is not a full-duplex call." : "Запись, транскрибация, ответ ИИ и озвучка выполняются отдельно; это не двусторонний звонок в реальном времени.",
    },
  ];

  if (nativeLayout) {
    const waveBarHeights = [14, 18, 23, 29, 35, 42, 48, 54, 49, 44, 58, 50, 44, 37, 31, 26, 21, 18, 15, 12, 10];

    return (
      <div className="apk-wave-view">
        <section className="apk-wave-studio">
          <h2>{isEn ? "Wave voice turns" : "Голосовые ходы Wave"}</h2>
          <p>{isEn
            ? "Speak, review the transcription in Chat, then listen to the completed reply. This is turn-based, not a live call."
            : "Продиктуйте запрос, проверьте транскрипцию в чате и прослушайте готовый ответ. Это режим по очереди, не live-звонок."}</p>

          <div className={`apk-wave-equalizer ${isVoiceRecording ? "is-listening" : ""} ${isVoiceTranscribing || isSending || isSpeaking ? "is-processing" : ""}`} aria-hidden="true">
            {waveBarHeights.map((height, index) => (
              <span key={index} style={{ "--bar-index": index, "--bar-height": `${height}px` } as React.CSSProperties} />
            ))}
          </div>
          <span className="apk-wave-mic-hint">
            {isVoiceTranscribing
              ? (isEn ? "Transcribing…" : "Распознаю речь…")
              : isSending
                ? (isEn ? "Waiting for the Chat reply…" : "Ожидаю ответ чата…")
                : isSpeaking
                  ? (isEn ? "Speaking the reply" : "Озвучиваю ответ")
              : isVoiceRecording
                ? (isEn ? "Listening · tap to finish" : "Слушаю · нажмите, чтобы закончить")
                : (isEn ? "Ready for a voice turn" : "Готов к голосовому запросу")}
          </span>
        </section>

        <div className="apk-wave-section-heading">
          <h2>{isEn ? "What works" : "Что работает"}</h2>
        </div>
        <div className="apk-wave-capabilities">
          {capabilities.map((cap) => (
            <article className="apk-wave-capability" key={cap.title}>
              <span><cap.icon className="h-4 w-4" /></span>
              <h3>{cap.title}</h3>
              <p>{cap.desc}</p>
            </article>
          ))}
        </div>

        <div className="apk-wave-actions">
          <button
            type="button"
            className={`apk-wave-mic ${isVoiceRecording ? "is-recording" : ""} ${isVoiceTranscribing ? "is-processing" : ""}`}
            onClick={() => {
              if (isSpeaking) stopResponseSpeech();
              if (!isVoiceTranscribing && !isSending) onToggleVoice?.();
            }}
            disabled={isVoiceTranscribing || isSending}
            aria-pressed={isVoiceRecording}
            aria-label={isVoiceRecording ? (isEn ? "Stop recording" : "Остановить запись") : (isEn ? "Start voice turn" : "Начать голосовой ход")}
          >
            {isVoiceTranscribing || isSending
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : isVoiceRecording
                ? <MicOff className="h-4 w-4" />
                : <Mic className="h-4 w-4" />}
            {isVoiceRecording ? (isEn ? "Finish" : "Готово") : (isEn ? "Speak" : "Говорить")}
          </button>
          {latestAssistant?.content && (
            <button type="button" className="apk-wave-library" onClick={() => speakResponse(latestAssistant.content)}>
              <Volume2 className="h-4 w-4" />{isEn ? "Play reply" : "Озвучить ответ"}
            </button>
          )}
          {isSpeaking && (
            <button type="button" className="apk-wave-library" onClick={stopResponseSpeech}>
              {isEn ? "Stop reply" : "Остановить озвучку"}
            </button>
          )}
          {onOpenLibrary && (
            <button type="button" className="apk-wave-library" onClick={onOpenLibrary}>
              <BookOpen className="h-4 w-4" />Library
            </button>
          )}
          <button type="button" className="apk-wave-chat" onClick={onGoToChat}>
            <MessageSquare className="h-4 w-4" />{isEn ? "Open Chat" : "В чат"}
          </button>
        </div>
        {speechError && <p role="status" className="apk-wave-mic-hint">{isEn ? "Browser speech playback is unavailable. Try another browser." : "Озвучка недоступна в этом браузере. Попробуйте другой браузер."}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8">
      <PageHeader
        title="IGseek Wave"
        description={isEn
          ? "Voice turns: record a request, let Chat transcribe and answer, then hear the reply with your browser's speech engine. Not full-duplex realtime."
          : "Голосовые ходы: запишите запрос, дождитесь транскрибации и ответа чата, затем прослушайте его голосом браузера. Это не full-duplex режим."}
      />

      <div className="ig-page-card fx-rise fx-rise-1 rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-brand/30 bg-brand/10 text-brand">
              <Mic className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">
                {isEn ? "Voice turn status" : "Состояние голосового хода"}
              </div>
              <div aria-live="polite" className="text-xs text-muted-foreground">
                {isVoiceRecording
                  ? (isEn ? "Listening · tap Speak to finish" : "Слушаю · нажмите «Говорить», чтобы закончить")
                  : isVoiceTranscribing
                    ? (isEn ? "Transcribing audio…" : "Распознаю запись…")
                    : isSending
                      ? (isEn ? "Waiting for Chat…" : "Ожидаю ответ чата…")
                      : isSpeaking
                        ? (isEn ? "Speaking response…" : "Озвучиваю ответ…")
                        : (isEn ? "Ready" : "Готово")}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 flex h-12 items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-surface-elevated/40 px-4">
          {[22, 42, 65, 38, 80, 52, 92, 60, 44, 76, 36, 54, 28].map((h, idx) => (
            <span
              key={idx}
              className="fx-wave-bar w-1.5 rounded-full bg-brand/45"
              style={{ height: `${Math.round((h / 100) * 32)}px`, animationDelay: `${idx * 0.09}s` }}
            />
          ))}
        </div>
      </div>

      <div className="fx-assemble grid grid-cols-1 gap-3 sm:grid-cols-2">
        {capabilities.map((cap) => (
          <div
            key={cap.title}
            className="ig-page-card rounded-xl border border-border bg-surface p-4 transition-colors hover:border-brand/40"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated text-brand">
                <cap.icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">{cap.title}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{cap.desc}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4 rounded-xl border border-dashed border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div role={speechError ? "alert" : undefined} className="text-xs leading-relaxed text-muted-foreground">
          {speechError
            ? (isEn ? "Browser speech playback is unavailable. Try another browser." : "Озвучка недоступна в этом браузере. Попробуйте другой браузер.")
            : (isEn
                ? "Wave uses sequential voice turns. It does not listen while the AI speaks; stop playback and start another recording to interrupt."
                : "Wave работает по очереди и не слушает, пока говорит ИИ. Чтобы прервать ответ, остановите озвучку и начните новую запись.")}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isSpeaking) stopResponseSpeech();
              if (!isVoiceTranscribing && !isSending) onToggleVoice?.();
            }}
            disabled={isVoiceTranscribing || isSending}
            aria-pressed={isVoiceRecording}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isVoiceTranscribing || isSending
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : isVoiceRecording
                ? <MicOff className="h-3.5 w-3.5" />
                : <Mic className="h-3.5 w-3.5" />}
            <span>
              {isVoiceTranscribing
                ? (isEn ? "Transcribing…" : "Распознаю…")
                : isSending
                  ? (isEn ? "Waiting…" : "Ожидаю…")
                  : isVoiceRecording
                    ? (isEn ? "Finish recording" : "Завершить запись")
                    : (isEn ? "Start voice turn" : "Начать голосовой ход")}
            </span>
          </button>
          {latestAssistant?.content && (
            <button
              type="button"
              onClick={() => speakResponse(latestAssistant.content)}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-brand/50"
            >
              <Volume2 className="h-3.5 w-3.5 text-brand" />
              <span>{isEn ? "Play last reply" : "Озвучить ответ"}</span>
            </button>
          )}
          {isSpeaking && (
            <button
              type="button"
              onClick={stopResponseSpeech}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-brand/50"
            >
              <span>{isEn ? "Stop reply" : "Остановить озвучку"}</span>
            </button>
          )}
          {onOpenLibrary && (
            <button
              onClick={onOpenLibrary}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-brand/50 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-brand" />
              <span>{t("Library")}</span>
            </button>
          )}
          <button
            onClick={onGoToChat}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{t("Back to Chat")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function DocsView({ onOpenLibrary }: { onOpenLibrary?: () => void }) {
  const t = useT();
  const inWebView = isEmbeddedWebView();
  const [activeDoc, setActiveDoc] = useState<{
    type: LegalDocType;
    title: string;
    url: string;
  } | null>(null);
  const docs: Array<{ type: LegalDocType; title: string; desc: string; href: string }> = [
    {
      type: "terms",
      title: t("User Agreement"),
      desc: t("General terms of use."),
      href: USER_AGREEMENT_URL,
    },
    {
      type: "privacy",
      title: t("Privacy Policy"),
      desc: t("How we handle your data."),
      href: PRIVACY_POLICY_URL,
    },
    {
      type: "ai",
      title: t("Project & AI Agreement"),
      desc: t("Rules that cover the project and its AI."),
      href: "https://telegra.ph/Polzovatelskoe-soglashenie-proekta-i-nejroseti-06-24",
    },
  ];
  return (
    <div>
      <PageHeader
        title={t("Docs")}
        description={t("Legal documents and support contacts.")}
        actions={
          onOpenLibrary ? (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-foreground hover:border-brand/50 transition-colors cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-brand" />
              <span>{t("Open Library")}</span>
            </button>
          ) : undefined
        }
      />

      <div className="fx-assemble grid grid-cols-1 gap-3">
        {docs.map((d) =>
          inWebView ? (
            <button
              key={d.href}
              type="button"
              onClick={() => setActiveDoc({ type: d.type, title: d.title, url: d.href })}
              className="ig-page-card group flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 text-left transition-colors hover:border-brand/50 cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated">
                  <FileText className="h-4 w-4 text-brand" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{d.title}</div>
                  <p className="mt-0.5 text-[12px] text-muted-foreground truncate">{d.desc}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground group-hover:border-brand/50 group-hover:text-brand">
                {t("Open")} <ArrowUpRight className="h-3 w-3" />
              </span>
            </button>
          ) : (
            <a
              key={d.href}
              href={d.href}
              target="_blank"
              rel="noreferrer noopener"
              className="ig-page-card group flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-brand/50"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated">
                  <FileText className="h-4 w-4 text-brand" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{d.title}</div>
                  <p className="mt-0.5 text-[12px] text-muted-foreground truncate">{d.desc}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground group-hover:border-brand/50 group-hover:text-brand">
                {t("Open")} <ArrowUpRight className="h-3 w-3" />
              </span>
            </a>
          ),
        )}
      </div>

      <div className="ig-page-card fx-rise fx-rise-3 mt-6 rounded-xl border border-border bg-surface p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          <MessageCircle className="h-3.5 w-3.5 text-brand" />
          {t("Support contact")}
        </div>
        <a
          href="https://t.me/SMIling_O_O"
          target="_blank"
          rel="noreferrer noopener"
          className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
        >
          @SMIling_O_O
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
        <p className="mt-1 text-[12px] text-muted-foreground">{t("Reach out on Telegram")}</p>
      </div>

      <LegalDocModal
        docType={activeDoc?.type ?? null}
        fallbackTitle={activeDoc?.title ?? ""}
        externalUrl={activeDoc?.url ?? USER_AGREEMENT_URL}
        onClose={() => setActiveDoc(null)}
      />
    </div>
  );
}

function GmailAuthModal({
  onClose,
  onConnected,
  pendingEmail,
}: {
  onClose: () => void;
  onConnected?: () => void;
  pendingEmail?: {
    id?: string;
    action: string;
    to?: string;
    subject?: string;
    body?: string;
    attachments?: Array<{ filename: string; mimeType?: string; dataUrl?: string }>;
  } | null;
}) {
  const t = useT();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const res = await connectGmail();
      if (res?.accessToken) {
        toast.success(t("Gmail connected successfully!"));
        if (pendingEmail && pendingEmail.to && pendingEmail.body) {
          try {
            await sendGmailMessage({
              to: pendingEmail.to,
              subject: pendingEmail.subject || t("No Subject"),
              body: pendingEmail.body,
              attachments: pendingEmail.attachments,
            });
            toast.success(
              pendingEmail.attachments?.length
                ? `${t("Email sent successfully to")} ${pendingEmail.to}! (${t("Attached files:")} ${pendingEmail.attachments.length})`
                : `${t("Email sent successfully to")} ${pendingEmail.to}!`,
            );
          } catch (e: any) {
            console.error("Failed to send pending email:", e);
            toast.error(e?.message || t("Failed to send pending email"));
          }
        }
        onConnected?.();
        onClose();
      }
    } catch (err: any) {
      console.error("Gmail connect error:", err);
      setError(err?.message || t("Failed to connect to Google"));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 12 }}
        transition={{ duration: 0.2 }}
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#161618] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors"
          title={t("Close")}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3.5 mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 shadow-sm shrink-0">
            <MailIcon className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-white leading-tight">
              {t("Sign in to Gmail")}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t("Integrate with your Google email")}
            </p>
          </div>
        </div>

        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mb-4">
          {t("To work with your email (reading inbox, searching emails, composing and sending), the AI requires Google authorization. Sign in to your Google account to continue.")}
        </p>

        {pendingEmail && (
          <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/5 dark:bg-red-500/10 p-3 text-xs space-y-0.5">
            <div className="font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5 mb-1">
              <span>{t("Prepared email:")}</span>
            </div>
            {pendingEmail.to && (
              <div className="text-zinc-600 dark:text-zinc-400 truncate">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{t("To:")}</span> {pendingEmail.to}
              </div>
            )}
            {pendingEmail.subject && (
              <div className="text-zinc-600 dark:text-zinc-400 truncate">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{t("Subject:")}</span> {pendingEmail.subject}
              </div>
            )}
            {pendingEmail.attachments && pendingEmail.attachments.length > 0 && (
              <div className="text-zinc-600 dark:text-zinc-400 truncate">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{t("Attachments:")}</span>{" "}
                {pendingEmail.attachments.map((a) => a.filename).join(", ")}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2 mb-6">
          <div className="flex items-center gap-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <Check className="h-4 w-4 text-emerald-500 shrink-0" />
            <span>{t("AI can read and search the emails you need")}</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <Check className="h-4 w-4 text-emerald-500 shrink-0" />
            <span>{t("Automatic drafting and sending on your command")}</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <Check className="h-4 w-4 text-emerald-500 shrink-0" />
            <span>{t("Secure direct authorization via official Google OAuth")}</span>
          </div>
        </div>

        {error && (
          <div className="mb-4 text-xs text-red-500 dark:text-red-400 bg-red-500/10 p-2.5 rounded-lg border border-red-500/20">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-zinc-200 dark:border-white/10 px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {t("Cancel")}
          </button>
          <button
            onClick={handleConnect}
            disabled={connecting}
            className="flex-1 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-xs py-2.5 px-4 flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-60 cursor-pointer active:scale-98"
          >
            {connecting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t("Connecting…")}</span>
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24">
                  <path fill="#fff" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#fff" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#fff" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                  <path fill="#fff" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                </svg>
                <span>{t("Sign in with Google")}</span>
              </>
            )}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function AuthModal({
  onClose,
  onAuthed,
}: {
  onClose: () => void;
  onAuthed: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xl"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <AuthCard
        isModal={true}
        onClose={onClose}
        onSuccess={() => {
          onAuthed();
          onClose();
        }}
      />
    </motion.div>
  );
}

function SidebarToggleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8.85719 3H15.1428C16.2266 2.99999 17.1007 2.99998 17.8086 3.05782C18.5375 3.11737 19.1777 3.24318 19.77 3.54497C20.7108 4.02433 21.4757 4.78924 21.955 5.73005C22.2568 6.32234 22.3826 6.96253 22.4422 7.69138C22.5 8.39925 22.5 9.27339 22.5 10.3572V13.6428C22.5 14.7266 22.5 15.6008 22.4422 16.3086C22.3826 17.0375 22.2568 17.6777 21.955 18.27C21.4757 19.2108 20.7108 19.9757 19.77 20.455C19.1777 20.7568 18.5375 20.8826 17.8086 20.9422C17.1008 21 16.2266 21 15.1428 21H8.85717C7.77339 21 6.89925 21 6.19138 20.9422C5.46253 20.8826 4.82234 20.7568 4.23005 20.455C3.28924 19.9757 2.52433 19.2108 2.04497 18.27C1.74318 17.6777 1.61737 17.0375 1.55782 16.3086C1.49998 15.6007 1.49999 14.7266 1.5 13.6428V10.3572C1.49999 9.27341 1.49998 8.39926 1.55782 7.69138C1.61737 6.96253 1.74318 6.32234 2.04497 5.73005C2.52433 4.78924 3.28924 4.02433 4.23005 3.54497C4.82234 3.24318 5.46253 3.11737 6.19138 3.05782C6.89926 2.99998 7.77341 2.99999 8.85719 3ZM6.35424 5.05118C5.74907 5.10062 5.40138 5.19279 5.13803 5.32698C4.57354 5.6146 4.1146 6.07354 3.82698 6.63803C3.69279 6.90138 3.60062 7.24907 3.55118 7.85424C3.50078 8.47108 3.5 9.26339 3.5 10.4V13.6C3.5 14.7366 3.50078 15.5289 3.55118 16.1458C3.60062 16.7509 3.69279 17.0986 3.82698 17.362C4.1146 17.9265 4.57354 18.3854 5.13803 18.673C5.40138 18.8072 5.74907 18.8994 6.35424 18.9488C6.97108 18.9992 7.76339 19 8.9 19H9.5V5H8.9C7.76339 5 6.97108 5.00078 6.35424 5.05118ZM11.5 5V19H15.1C16.2366 19 17.0289 18.9992 17.6458 18.9488C18.2509 18.8994 18.5986 18.8072 18.862 18.673C19.4265 18.3854 19.8854 17.9265 20.173 17.362C20.3072 17.0986 20.3994 16.7509 20.4488 16.1458C20.4992 15.5289 20.5 14.7366 20.5 13.6V10.4C20.5 9.26339 20.4992 8.47108 20.4488 7.85424C20.3994 7.24907 20.3072 6.90138 20.173 6.63803C19.8854 6.07354 19.4265 5.6146 18.862 5.32698C18.5986 5.19279 18.2509 5.10062 17.6458 5.05118C17.0289 5.00078 16.2366 5 15.1 5H11.5ZM5 8.5C5 7.94772 5.44772 7.5 6 7.5H7C7.55229 7.5 8 7.94772 8 8.5C8 9.05229 7.55229 9.5 7 9.5H6C5.44772 9.5 5 9.05229 5 8.5ZM5 12C5 11.4477 5.44772 11 6 11H7C7.55229 11 8 11.4477 8 12C8 12.5523 7.55229 13 7 13H6C5.44772 13 5 12.5523 5 12Z"
        fill="currentColor"
      />
    </svg>
  );
}

function GoogleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.4-1.7 4.1-5.5 4.1-3.3 0-6-2.7-6-6.2s2.7-6.2 6-6.2c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.9 3.3 14.7 2.3 12 2.3 6.9 2.3 2.8 6.4 2.8 12s4.1 9.7 9.2 9.7c5.3 0 8.8-3.7 8.8-8.9 0-.6-.1-1.1-.2-1.6H12z" />
    </svg>
  );
}

function AppleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M16.365 12.83c-.02-2.03 1.66-3.01 1.73-3.06-.94-1.38-2.41-1.57-2.93-1.6-1.25-.13-2.44.74-3.07.74-.64 0-1.61-.72-2.65-.7-1.36.02-2.62.79-3.32 2.01-1.42 2.46-.36 6.09 1.01 8.08.67.97 1.47 2.06 2.51 2.02 1.01-.04 1.39-.65 2.61-.65s1.57.65 2.64.63c1.09-.02 1.78-.99 2.44-1.97.77-1.13 1.09-2.22 1.1-2.28-.02-.01-2.11-.81-2.13-3.22zm-2.11-5.9c.56-.68.94-1.62.83-2.55-.81.03-1.79.54-2.37 1.21-.52.6-.98 1.56-.86 2.47.9.07 1.83-.46 2.4-1.13z" />
    </svg>
  );
}

function AccentOnboardingModal({
  theme,
  onConfirm,
}: {
  theme: "light" | "dark";
  onConfirm: (accent: AccentId) => void | Promise<void>;
}) {
  const t = useT();
  const [picked, setPicked] = useState<AccentId | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked || saving) return;
    setSaving(true);
    try {
      await onConfirm(picked);
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 overflow-y-auto"
    >
      <motion.form
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md rounded-3xl border border-border bg-background/95 p-6 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)] shrink-0">
            <Palette className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">
              {t("Choose interface accent color")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("Required once during account registration")}
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed mb-4">
          {t("Pick the highlight color you want for IGseek. You can change it anytime later in Settings.")}
        </p>

        <div className="grid grid-cols-3 gap-2.5 mb-5">
          {ACCENT_PRESETS.map((item) => {
            const isSelected = picked === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setPicked(item.id);
                  applyAccent(item.id, theme);
                }}
                className={`rounded-2xl border p-3 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer text-center ${
                  isSelected
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground shadow-sm ring-1 ring-[var(--brand-border)] font-semibold scale-[1.02]"
                    : "border-border bg-surface hover:bg-surface-elevated text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  className="relative flex h-7 w-7 items-center justify-center rounded-full border border-black/10 dark:border-white/20 shadow-sm shrink-0"
                  style={{ background: item.swatch }}
                >
                  {isSelected && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                </span>
                <span className="text-[11px] leading-none truncate w-full">{t(item.name)}</span>
              </button>
            );
          })}
        </div>

        <button
          type="submit"
          disabled={!picked || saving}
          className="w-full rounded-full bg-[var(--brand)] hover:brightness-110 text-white py-3 px-5 text-sm font-semibold transition-all shadow-md active:scale-95 disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Complete registration")}
        </button>
      </motion.form>
    </motion.div>
  );
}

function ProfileModal({
  user,
  isGuest = false,
  usageUid = "guest",
  initialTab = "settings",
  subscription = DEFAULT_FREE_SUBSCRIPTION,
  getToken,
  onSubscriptionChange,
  onRequestAuth,
  onClose,
  onSignOut,
  nativeLayout = false,
  onOpenDrawer,
  onOpenAssistant,
  onLanguageChange,
  onUpdate,
  model,
  onModelChange,
  onAgentChange,
  onSaveCloudPrefs,
  onRequestConfirm,
}: {
  user: NonNullable<User>;
  isGuest?: boolean;
  usageUid?: string;
  initialTab?: "settings" | "personalization" | "subscription" | "account";
  subscription?: ClientSubscriptionState;
  getToken?: () => Promise<string>;
  onSubscriptionChange?: (next: ClientSubscriptionState) => void;
  onRequestAuth?: () => void;
  onClose: () => void;
  onSignOut: () => void;
  nativeLayout?: boolean;
  onOpenDrawer?: () => void;
  onOpenAssistant?: () => void;
  onLanguageChange?: (lang: LangCode) => void;
  onUpdate?: (patch: Partial<NonNullable<User>>) => void;
  model?: ModelId;
  onModelChange?: (m: ModelId) => void;
  onAgentChange?: (a: AgentId) => void;
  onSaveCloudPrefs?: (patch: Record<string, any>) => void;
  onRequestConfirm?: (cfg: ConfirmDialogConfig) => void;
}) {
  const t = useT();
  const lang = useLang();
  const { isPro: isProLimits } = usePromptLimits(usageUid);
  const isProPlan = Boolean(subscription?.isPro || isProLimits);
  const [activeTab, setActiveTab] = useState<"settings" | "personalization" | "subscription" | "account">(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [accent, setAccent] = useAccent();
  const [theme, setTheme] = useTheme();
  const [selectedModel, setSelectedModel] = useState<ModelId>(() => {
    return (window.localStorage.getItem("igseek:model") as ModelId | null) ?? model ?? "instinct";
  });
  const [styleInput, setStyleInput] = useState(() => window.localStorage.getItem("igseek:ai_style") || "");
  const [creativity, setCreativity] = useState(() => window.localStorage.getItem("igseek:ai_creativity") || "balance");
  const [lengthOpt, setLengthOpt] = useState(() => window.localStorage.getItem("igseek:ai_length") || "medium");
  const [currentAgent, setCurrentAgent] = useState(() => window.localStorage.getItem("igseek:agent") || "universal");
  const [cloudSync, setCloudSync] = useState<CloudSyncState>(() => ({
    uid: null,
    status: "idle",
    lastSyncedAt: null,
    error: null,
    counts: { projects: 0, chats: 0, library: 0, memories: 0 },
  }));
  const [manualSyncing, setManualSyncing] = useState(false);

  const isFirebaseCloudAccount = !isGuest && user.id !== GUEST_ID && !user.id.startsWith("local_");

  useEffect(() => {
    return subscribeCloudSyncState((state) => {
      setCloudSync(state);
    });
  }, []);

  const handleManualCloudSync = async () => {
    if (!isFirebaseCloudAccount || manualSyncing) return;
    setManualSyncing(true);
    try {
      const res = await forceCloudSync(user.id);
      if (res.ok) {
        toast.success(t("Cloud sync complete"));
      } else {
        toast.error(res.error || t("Cloud sync failed"));
      }
    } finally {
      setManualSyncing(false);
    }
  };

  const initials = user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const memberSince = new Date(user.since).toLocaleDateString(localeFor(lang), {
    year: "numeric",
    month: "long",
  });

  const handleSave = () => {
    window.localStorage.setItem("igseek:model", selectedModel);
    onModelChange?.(selectedModel);
    window.localStorage.setItem("igseek:ai_style", styleInput);
    window.localStorage.setItem("igseek:ai_creativity", creativity);
    window.localStorage.setItem("igseek:ai_length", lengthOpt);
    window.localStorage.setItem("igseek:agent", currentAgent);
    onAgentChange?.(currentAgent as AgentId);
    if (!isGuest) {
      onSaveCloudPrefs?.({
        model: selectedModel,
        agent: currentAgent,
        ai_style: styleInput,
        ai_creativity: creativity,
        ai_length: lengthOpt,
        theme,
        accent,
      });
    }
    window.dispatchEvent(new Event("igseek:settings-save"));
    onClose();
  };

  const handleReset = () => {
    setSelectedModel("instinct");
    window.localStorage.setItem("igseek:model", "instinct");
    onModelChange?.("instinct");
    setStyleInput("");
    setCreativity("balance");
    setLengthOpt("medium");
    setCurrentAgent("universal");
    onAgentChange?.("universal");
    window.localStorage.removeItem("igseek:ai_style");
    window.localStorage.removeItem("igseek:ai_creativity");
    window.localStorage.removeItem("igseek:ai_length");
    window.localStorage.setItem("igseek:agent", "universal");
    if (!isGuest) {
      onSaveCloudPrefs?.({
        model: "instinct",
        agent: "universal",
        ai_style: "",
        ai_creativity: "balance",
        ai_length: "medium",
      });
    }
  };

  if (nativeLayout) {
    if (activeTab === "subscription") {
      return (
        <main className="apk-settings-screen apk-settings-subscription">
          <header className="apk-settings-header">
            <button type="button" onClick={() => setActiveTab("settings")} aria-label={t("Back")} className="apk-settings-back"><ChevronLeft className="h-5 w-5" /></button>
            <div className="min-w-0 flex-1"><h1>{t("Subscription")}</h1><p>IGseek Pro</p></div>
          </header>
          <div className="apk-settings-scroll">
            <SubscriptionPanel
              uid={user.id}
              email={user.email}
              isGuest={Boolean(isGuest)}
              lang={lang}
              t={t}
              subscription={subscription}
              getToken={getToken ?? (async () => "")}
              onSubscriptionChange={(next) => onSubscriptionChange?.(next)}
              onRequestAuth={onRequestAuth}
            />
          </div>
        </main>
      );
    }

    return (
      <ApkSettingsScreen
        t={t}
        lang={lang}
        onLanguageChange={(next) => onLanguageChange?.(next)}
        user={user}
        isGuest={Boolean(isGuest)}
        subscription={subscription ?? DEFAULT_FREE_SUBSCRIPTION}
        sync={{
          status: cloudSync.status,
          lastSyncedAt: cloudSync.lastSyncedAt,
          error: cloudSync.error,
          counts: cloudSync.counts,
        }}
        onSync={() => void handleManualCloudSync()}
        onSignOut={onSignOut}
        onOpenPro={() => setActiveTab("subscription")}
        theme={theme}
        onThemeChange={(next) => setTheme(next)}
        accent={accent}
        onAccentChange={(next) => setAccent(next as AccentId)}
        onOpenDrawer={() => onOpenDrawer?.()}
        onClose={onClose}
      >
        <button type="button" onClick={onOpenAssistant} className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left" data-testid="apk-open-assistant">
          <Sparkles className="h-5 w-5 shrink-0 text-brand" />
          <span><span className="block text-sm font-medium">{lang === "ru" ? "Помощник Pro" : "Pro Assistant"}</span><span className="block text-xs text-muted-foreground">{lang === "ru" ? "Брифинг · Inbox Zero · Автопилот" : "Briefing · Inbox Zero · Autopilot"}</span></span>
        </button>
        <PushNotificationSettingsSection />
      </ApkSettingsScreen>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-4 overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="glass-card relative w-full max-w-lg rounded-2xl border border-white/15 bg-surface/95 p-6 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] my-auto max-h-[90vh] flex flex-col"
      >
        <button
          onClick={onClose}
          className="glass-button absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground cursor-pointer z-10"
          aria-label={t("Close")}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 border-b border-border/70 pb-4 shrink-0 pr-8">
          <div className="relative h-10 w-10 shrink-0 rounded-full bg-brand flex items-center justify-center text-xs font-bold text-white shadow-md">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate text-foreground">{user.name}</div>
            <div className="text-[11px] text-muted-foreground truncate">{user.email || t("Guest")}</div>
          </div>
        </div>

        <div className="flex items-center justify-center border-b border-border/70 py-3 shrink-0">
          <div className="flex w-full rounded-xl border border-border bg-surface-elevated/60 p-0.5 text-xs">
            <button
              onClick={() => setActiveTab("settings")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "settings" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("AI Model")}
            </button>
            <button
              onClick={() => setActiveTab("personalization")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "personalization" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Interface")}
            </button>
            <button
              onClick={() => setActiveTab("subscription")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "subscription" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Subscription")}
            </button>
            <button
              onClick={() => setActiveTab("account")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "account" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Account")}
            </button>
          </div>
        </div>

        <div className="mt-4 flex-1 overflow-y-auto space-y-5 pr-1 text-xs">
          {activeTab === "settings" ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-foreground flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand" />
                  {t("AI settings & style")}
                </span>
                <button
                  onClick={handleReset}
                  className="text-xs text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                >
                  {t("Reset")}
                </button>
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-brand" />
                  {t("Language model")}
                </label>
                <p className="text-[11px] text-muted-foreground">
                  {t("Choose the base language model for chatting and generation")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MODELS.map((m) => {
                    const isSelected = selectedModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedModel(m.id)}
                        className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? "border-brand bg-brand/15 text-brand shadow-sm ring-1 ring-brand/50 font-semibold"
                            : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 w-full">
                          <span className="font-medium text-xs text-foreground truncate">{m.name}</span>
                          {isSelected && <Check className="h-3.5 w-3.5 text-brand shrink-0" />}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 mt-1.5">
                          <span className="text-[10px] text-muted-foreground">{t(m.tag)}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                              isProPlan
                                ? "bg-brand/20 text-brand border border-brand/40"
                                : "bg-foreground/10 text-muted-foreground"
                            }`}
                          >
                            {isProPlan ? "Pro" : "Free"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-foreground flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5">✍️ {t("Personality / communication style")}</span>
                  {!isProPlan && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand">
                      <Crown className="h-2.5 w-2.5" /> PRO
                    </span>
                  )}
                </label>
                <p className="text-[11px] text-muted-foreground">
                  {t("Describe how the AI should communicate — tone, manner, persona")}
                </p>
                <textarea
                  value={styleInput}
                  readOnly={!isProPlan}
                  onClick={() => {
                    if (!isProPlan) {
                      toast.info(
                        lang === "ru"
                          ? "Свой стиль и системная роль ИИ доступны в IGseek Pro"
                          : "Custom AI personality & style is an IGseek Pro feature",
                      );
                      setActiveTab("subscription");
                    }
                  }}
                  onChange={(e) => {
                    if (isProPlan) setStyleInput(e.target.value);
                  }}
                  placeholder={t("E.g.: reply like a cynical noir detective, always brief and sarcastic")}
                  rows={3}
                  className={`w-full rounded-xl border border-border/80 bg-surface-elevated/50 p-3 text-xs text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-brand transition-colors resize-none ${!isProPlan ? "opacity-75 cursor-pointer" : ""}`}
                />
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5">{t("Creativity")}</span>
                  {!isProPlan && (
                    <span className="text-[10px] font-semibold text-brand">PRO</span>
                  )}
                </label>
                <p className="text-[11px] text-muted-foreground">{t("Precision vs. unpredictability of answers")}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: "exact", label: t("Exact"), pro: true },
                    { id: "balance", label: `⚖️ ${t("Balance")}`, pro: false },
                    { id: "vivid", label: t("Vivid"), pro: true },
                    { id: "chaos", label: t("Chaos"), pro: true },
                  ].map((item) => {
                    const locked = item.pro && !isProPlan;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            toast.info(
                              lang === "ru"
                                ? "Тонкая настройка креативности ИИ доступна в IGseek Pro"
                                : "Custom AI creativity presets are available in IGseek Pro",
                            );
                            setActiveTab("subscription");
                            return;
                          }
                          setCreativity(item.id);
                        }}
                        className={`rounded-xl border p-2.5 text-center font-medium transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          creativity === item.id
                            ? "border-brand bg-brand/15 text-brand shadow-sm"
                            : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span>{item.label}</span>
                        {locked && <Lock className="h-3 w-3 opacity-60 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5">{t("Response length")}</span>
                  {!isProPlan && (
                    <span className="text-[10px] font-semibold text-brand">PRO</span>
                  )}
                </label>
                <p className="text-[11px] text-muted-foreground">{t("How much the AI writes per message")}</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "short", label: `⚡ ${t("Short")}`, hint: t("~1-3 sentences"), pro: true },
                    { id: "medium", label: t("Medium"), hint: t("~1 paragraph"), pro: false },
                    { id: "long", label: t("Long"), hint: t("detailed"), pro: true },
                    { id: "unlimited", label: `∞ ${t("Unlimited")}`, hint: t("full longform"), pro: true },
                  ].map((item) => {
                    const locked = item.pro && !isProPlan;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            toast.info(
                              lang === "ru"
                                ? "Выбор длины ответов доступен в IGseek Pro"
                                : "Custom response length modes are available in IGseek Pro",
                            );
                            setActiveTab("subscription");
                            return;
                          }
                          setLengthOpt(item.id);
                        }}
                        className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                          lengthOpt === item.id
                            ? "border-brand bg-brand/15 text-brand shadow-sm"
                            : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <div className="font-medium flex items-center justify-between gap-1">
                          <span>{item.label}</span>
                          {locked && <Lock className="h-3 w-3 opacity-60 shrink-0" />}
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{item.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center gap-1.5">
                  {t("Mode / Agent")}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { id: "universal", name: t("Universal"), desc: t("Direct, witty, versatile"), pro: false },
                    { id: "mentor", name: t("Learning"), desc: t("Explains & takes structured notes"), pro: false },
                    { id: "psy", name: t("Psychologist"), desc: t("Brutal honesty, no sugarcoating"), pro: false },
                    { id: "coder", name: t("Code"), desc: t("Programming, debugging"), pro: true },
                    { id: "hacker", name: t("Hacker"), desc: t("Cybersecurity, OSINT, deeply technical"), pro: true },
                  ].map((agentItem) => {
                    const locked = agentItem.pro && !isProPlan;
                    return (
                      <button
                        key={agentItem.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            toast.info(
                              lang === "ru"
                                ? `Спецагент «${agentItem.name}» доступен в IGseek Pro`
                                : `${agentItem.name} Pro agent is available in IGseek Pro`,
                            );
                            setActiveTab("subscription");
                            return;
                          }
                          setCurrentAgent(agentItem.id as any);
                        }}
                        className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                          currentAgent === agentItem.id
                            ? "border-brand bg-brand/15 text-brand shadow-sm"
                            : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <div className="font-medium flex items-center justify-between gap-1">
                          <span>{agentItem.name}</span>
                          {locked && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold text-brand">
                              <Lock className="h-2.5 w-2.5" /> PRO
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">{agentItem.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <PushNotificationSettingsSection />
            </>
          ) : activeTab === "personalization" ? (
            <div className="rounded-2xl border border-border/70 bg-surface-elevated/40 p-4 sm:p-5 space-y-5 shadow-sm">
              <div className="flex items-center justify-between pb-1 border-b border-border/50">
                <span className="font-semibold text-sm text-foreground flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand" />
                  {t("Interface & appearance")}
                </span>
                <button
                  onClick={() => setAccent("default")}
                  className="text-xs text-muted-foreground hover:text-destructive transition-colors cursor-pointer px-2 py-1 rounded-md hover:bg-destructive/10"
                >
                  {t("Reset accent")}
                </button>
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center gap-1.5">
                  {t("Interface theme")}
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTheme("dark")}
                    className={`rounded-xl border p-2.5 flex items-center justify-center gap-2 font-medium transition-all cursor-pointer ${
                      theme === "dark"
                        ? "border-brand bg-brand/15 text-brand shadow-sm"
                        : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Moon className="h-4 w-4" /> {t("Dark")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("light")}
                    className={`rounded-xl border p-2.5 flex items-center justify-center gap-2 font-medium transition-all cursor-pointer ${
                      theme === "light"
                        ? "border-[#18181b] bg-[#18181b]/15 text-[#18181b] dark:border-white dark:bg-white/15 dark:text-white shadow-sm"
                        : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Sun className="h-4 w-4" /> {t("Light")}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="font-medium text-foreground flex items-center gap-1.5">
                  {t("Accent color")}
                </label>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {t("Primary UI highlight color. Default for light theme is black, and for dark theme is red.")}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {ACCENT_PRESETS.map((item) => {
                    const isSelected = accent === item.id;
                    const isFreeAccent = item.id === "default" || item.id === "black" || item.id === "blue";
                    const isLockedAccent = !isFreeAccent && !isProPlan;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (isLockedAccent) {
                            toast.info(
                              lang === "ru"
                                ? "Премиальные цветовые акценты доступны в IGseek Pro"
                                : "Premium accent color themes are available in IGseek Pro",
                            );
                            setActiveTab("subscription");
                            return;
                          }
                          setAccent(item.id);
                        }}
                        className={`relative rounded-xl border p-2.5 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer text-center ${
                          isSelected
                            ? "border-brand bg-brand/15 text-brand shadow-sm ring-1 ring-brand/50 font-semibold"
                            : "border-border/70 bg-surface-elevated/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {isLockedAccent && (
                          <span className="absolute top-1.5 right-1.5 rounded-full bg-brand/15 px-1 text-[8px] font-bold text-brand">
                            PRO
                          </span>
                        )}
                        <span
                          className="h-5 w-5 rounded-full border border-white/20 shadow-sm shrink-0"
                          style={{ background: item.swatch }}
                        />
                        <span className="text-[11px] leading-none truncate w-full">{t(item.name)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : activeTab === "subscription" ? (
            <SubscriptionPanel
              uid={user.id}
              email={user.email}
              isGuest={Boolean(isGuest)}
              lang={lang}
              t={t}
              subscription={subscription}
              getToken={getToken ?? (async () => "")}
              onSubscriptionChange={(next) => onSubscriptionChange?.(next)}
              onRequestAuth={onRequestAuth}
            />
          ) : (
            <>
              <div className="glass-card rounded-xl border border-border/80 bg-surface-elevated/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    {isFirebaseCloudAccount ? (
                      <Cloud className="h-4 w-4 text-brand" />
                    ) : (
                      <CloudOff className="h-4 w-4 text-amber-500" />
                    )}
                    <span>{t("Cloud sync")}</span>
                  </div>
                  {isFirebaseCloudAccount ? (
                    <button
                      type="button"
                      disabled={manualSyncing || cloudSync.status === "syncing"}
                      onClick={() => void handleManualCloudSync()}
                      className="glass-button inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-elevated transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${manualSyncing || cloudSync.status === "syncing" ? "animate-spin" : ""}`} />
                      {manualSyncing || cloudSync.status === "syncing" ? t("Syncing…") : t("Sync now")}
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      {t("Local-only mode")}
                    </span>
                  )}
                </div>

                {isFirebaseCloudAccount ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: t("Projects"), value: cloudSync.counts.projects },
                        { label: t("Chats"), value: cloudSync.counts.chats },
                        { label: t("Library"), value: cloudSync.counts.library },
                        { label: t("Memory"), value: cloudSync.counts.memories },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="rounded-lg border border-border/60 bg-background/60 px-2.5 py-2 text-center"
                        >
                          <div className="font-mono text-sm font-semibold tabular-nums text-foreground">
                            {stat.value}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">{stat.label}</div>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                        <Check className="h-3 w-3" />
                        {t("Synced with Firebase")}
                      </span>
                      {cloudSync.lastSyncedAt && (
                        <span>
                          {t("Last synced")}:{" "}
                          {new Date(cloudSync.lastSyncedAt).toLocaleTimeString(localeFor(lang), {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {t("Sign in with Firebase to sync Projects, Library, Memory, and Chats across devices.")}
                  </p>
                )}
              </div>

              <div className="glass-card rounded-xl border border-border/80 bg-surface-elevated/40 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Sparkles className="h-4 w-4 text-brand" />
                  {t("Account capabilities")}
                </div>
                <ul className="space-y-2 text-[12px] text-foreground/90">
                  {[
                    t("Multi-model AI chat and reasoning"),
                    t("Specialized agents and experts"),
                    t("Code generation and interactive artifacts"),
                    t("Semantic memory and web search"),
                  ].map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-brand shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-3 border-t border-border/60 flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">{t("Clear all cached data and restart")}</span>
                <button
                  type="button"
                  onClick={() => {
                    const doReset = async () => {
                      try {
                        await supabase.auth.signOut();
                      } catch {}
                      try {
                        const keysToRemove = [];
                        for (let i = 0; i < window.localStorage.length; i++) {
                          const k = window.localStorage.key(i);
                          if (k && k.startsWith("igseek:") && !k.startsWith("igseek:device_usage:") && k !== "igseek:device-fp") {
                            keysToRemove.push(k);
                          }
                        }
                        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
                        window.sessionStorage.clear();
                      } catch {}
                      window.location.href = "/";
                    };
                    if (onRequestConfirm) {
                      onRequestConfirm({
                        title: t("Reset app data"),
                        description: t("Reset all data and start fresh? This will clear local storage and sign out."),
                        confirmLabel: t("Reset"),
                        cancelLabel: t("Cancel"),
                        variant: "warning",
                        onConfirm: doReset,
                      });
                    } else {
                      void doReset();
                    }
                  }}
                  className="glass-button inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t("Reset app data")}
                </button>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
                <span>{t("Member since")} {memberSince}</span>
                <button
                  onClick={onSignOut}
                  className="glass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-medium text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5 rotate-180" />
                  {t("Sign out")}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-3 border-t border-border/70 pt-4 shrink-0">
          <button
            onClick={onClose}
            className="rounded-xl border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            {t("Cancel")}
          </button>
          <button
            onClick={handleSave}
            className="rounded-xl bg-foreground text-background dark:bg-[var(--brand)] dark:text-white hover:opacity-90 px-5 py-2 text-xs font-bold transition-all shadow-md cursor-pointer"
          >
            {t("Save")}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function PushNotificationSettingsSection() {
  const t = useT();
  const [supported] = useState(() => isPushNotificationSupported());
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() => getNotificationPermission());
  const [enabled, setEnabled] = useState<boolean>(() => isPushNotificationsEnabled());
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const sync = () => {
      setPermission(getNotificationPermission());
      setEnabled(isPushNotificationsEnabled());
    };
    window.addEventListener("igseek:notifications-pref-changed", sync);
    return () => window.removeEventListener("igseek:notifications-pref-changed", sync);
  }, []);

  const handleToggle = async () => {
    if (!enabled) {
      if (supported && permission !== "granted") {
        const result = await requestPushNotificationPermission();
        setPermission(result);
        if (result === "denied") {
          toast.error(t("Notifications are blocked in browser settings."));
          return;
        }
      }
      setPushNotificationsEnabled(true);
      setEnabled(true);
      toast.success(t("AI push notifications enabled"));
    } else {
      setPushNotificationsEnabled(false);
      setEnabled(false);
      toast.info(t("AI push notifications paused"));
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      if (supported && permission === "default") {
        const res = await requestPushNotificationPermission();
        setPermission(res);
      }
      await triggerOrSchedulePushNotification({
        id: `test_${Date.now()}`,
        title: t("IGseek AI Push Ready"),
        body: t("AI can now notify you about Google Tasks, Calendar events, Gmail, and reminders."),
        source: "general",
      });
    } finally {
      setTesting(false);
    }
  };

  const statusText = !supported
    ? t("In-app notifications only")
    : permission === "granted"
      ? enabled
        ? t("Active (Tasks, Calendar, Gmail & AI)")
        : t("Paused")
      : permission === "denied"
        ? t("Blocked by browser")
        : t("Permission needed");

  return (
    <div className="rounded-xl border border-border/80 bg-surface-elevated/40 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="font-medium text-foreground flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5 text-brand shrink-0" />
            <span>{t("AI Push Notifications")}</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {t("Allow IGseek to send push alerts for Google Tasks, Calendar, Gmail, timers, and reminders.")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled && permission !== "denied"}
          onClick={() => void handleToggle()}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            enabled && permission !== "denied" ? "bg-brand" : "bg-foreground/20"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
              enabled && permission !== "denied" ? "translate-x-4.5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
        <span className="text-[11px] text-muted-foreground truncate">{statusText}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {supported && permission !== "granted" && permission !== "denied" && (
            <button
              type="button"
              onClick={async () => {
                const res = await requestPushNotificationPermission();
                setPermission(res);
                if (res === "granted") {
                  setEnabled(true);
                  toast.success(t("Browser push permission granted"));
                }
              }}
              className="rounded-lg border border-brand/40 bg-brand/10 px-2.5 py-1 text-[11px] font-medium text-brand hover:bg-brand/20 transition-colors cursor-pointer"
            >
              {t("Allow")}
            </button>
          )}
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="rounded-lg border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-elevated transition-colors disabled:opacity-50 cursor-pointer"
          >
            {testing ? t("Sending…") : t("Test push")}
          </button>
        </div>
      </div>
    </div>
  );
}

type MemoryAttachment = {
  name: string;
  type: string;
  size?: number;
  dataUrl?: string;
  textContent?: string;
};

type Memory = { id: string; content: string; kind: string; created_at: string; attachment?: MemoryAttachment };

const KIND_LABELS: Record<string, { label: string; color: string }> = {
  name: { label: "Name", color: "text-emerald-400" },
  preference: { label: "Preference", color: "text-brand" },
  tech: { label: "Tech", color: "text-sky-400" },
  project: { label: "Project", color: "text-amber-400" },
  goal: { label: "Goal", color: "text-fuchsia-400" },
  device: { label: "Device", color: "text-cyan-400" },
  interest: { label: "Interest", color: "text-orange-400" },
  style: { label: "Style", color: "text-violet-400" },
  other: { label: "Other", color: "text-muted-foreground" },
};

function MemoryModal({ onClose, lang: _lang }: { onClose: () => void; lang: LangCode }) {
  const t = useT();
  const lang = useLang();
  const [items, setItems] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftKind, setDraftKind] = useState<string>("other");
  const [draftAttachment, setDraftAttachment] = useState<MemoryAttachment | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const [query, setQuery] = useState("");
  const memFileInputRef = useRef<HTMLInputElement | null>(null);
  const memDraftRef = useRef<HTMLTextAreaElement | null>(null);
  const syncMemDraftHeight = useAutoResizeTextarea(memDraftRef, draft, {
    maxViewportFraction: 0.35,
  });

  const getSessionInfo = async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token || "";
    const uid = data.session?.user?.id || "";
    const isLocal = token.startsWith("local_") || uid.startsWith("local_");
    const isFirebase = Boolean(uid && !isLocal && uid !== GUEST_ID);
    const isValid = isFirebase || isLocal;
    return { token, uid, isLocal, isFirebase, isValid };
  };

  const loadFromApiFallback = async (token: string) => {
    try {
      const res = await fetch("/api/memory", {
        headers: { authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const j = (await res.json()) as { items: Memory[] };
        setItems(Array.isArray(j.items) ? j.items : []);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let unsubCloud: (() => void) | null = null;
    let fallbackToken = "";
    let usingFirebase = false;

    const init = async () => {
      setLoading(true);
      try {
        const { token, uid, isFirebase, isLocal, isValid } = await getSessionInfo();
        if (cancelled) return;
        if (!isValid) {
          setItems([]);
          setLoading(false);
          return;
        }
        if (isFirebase && uid) {
          usingFirebase = true;
          unsubCloud = subscribeCloudMemories(
            uid,
            (rows) => {
              if (cancelled) return;
              setItems(rows as Memory[]);
              setLoading(false);
            },
            () => {
              if (!cancelled && token) void loadFromApiFallback(token);
            },
          );
          return;
        }
        if (isLocal && token) {
          fallbackToken = token;
          await loadFromApiFallback(token);
        } else {
          setLoading(false);
        }
      } catch (e: any) {
        if (!cancelled) {
          toast.error(e?.message || t("Failed to load memory"));
          setLoading(false);
        }
      }
    };

    void init();
    const onUpdated = () => {
      if (!usingFirebase && fallbackToken) void loadFromApiFallback(fallbackToken);
    };
    window.addEventListener("igseek:memory-updated", onUpdated);
    return () => {
      cancelled = true;
      unsubCloud?.();
      window.removeEventListener("igseek:memory-updated", onUpdated);
    };
  }, []);

  const handleMemFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isTxt =
      file.type.startsWith("text/") ||
      /\.(txt|md|json|csv|tsv|js|ts|tsx|jsx|py|d|di|c|h|cpp|rs|go|java|html|css|xml|yaml|yml|log|sql|sh|env)$/i.test(file.name);
    const isDocFile = /\.(docx?|docm|dotx|dotm|odt|ott|ods|ots|odp|otp|rtf|xlsx?|xlsm|xlsb|xltx|xltm|pptx?|pptm|ppsx|ppsm|potx|potm|pdf|fb2|epub)$/i.test(file.name);

    const finalizeAttachment = async (rawDataUrl?: string, textContent?: string) => {
      let safeDataUrl = rawDataUrl;
      if (safeDataUrl && file.type.startsWith("image/") && safeDataUrl.length > 520_000) {
        safeDataUrl = await compressBrowserImageDataUrl(safeDataUrl, 1200, 520_000);
      }
      if (safeDataUrl && safeDataUrl.length > 750_000) {
        if (textContent) {
          safeDataUrl = undefined;
        } else {
          toast.error("Файл слишком большой (лимит ~550 КБ для вложений в Memory HUD).");
          if (memFileInputRef.current) memFileInputRef.current.value = "";
          return;
        }
      }
      setDraftAttachment({
        name: file.name,
        type: file.type || (isTxt ? "text/plain" : "application/octet-stream"),
        size: file.size,
        ...(safeDataUrl ? { dataUrl: safeDataUrl } : {}),
        ...(textContent ? { textContent } : {}),
      });
    };

    if (isTxt) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const textContent = String(ev.target?.result || "").slice(0, 24000);
        const r2 = new FileReader();
        r2.onload = (ev2) => {
          void finalizeAttachment(ev2.target?.result as string, textContent);
        };
        r2.readAsDataURL(file);
      };
      reader.readAsText(file);
    } else if (isDocFile) {
      void (async () => {
        try {
          const [{ parseAttachment }, rawDataUrl] = await Promise.all([
            import("@/lib/file-parsers"),
            new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = (ev) => resolve(String(ev.target?.result || ""));
              r.onerror = () => resolve("");
              r.readAsDataURL(file);
            }),
          ]);
          const parsedRes = await parseAttachment(file);
          const extractedText = parsedRes?.content && !parsedRes.content.startsWith("[Attachment]")
            ? parsedRes.content.slice(0, 24000)
            : undefined;
          await finalizeAttachment(rawDataUrl || undefined, extractedText);
        } catch {
          toast.error("Не удалось прочитать файл документа.");
        }
      })();
    } else {
      const reader = new FileReader();
      reader.onload = (ev) => {
        void finalizeAttachment(ev.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const addMemory = async () => {
    const text = draft.trim();
    if (!text && !draftAttachment) return;
    const finalContent = text || `${t("Memory attachment:")} ${draftAttachment?.name}`;
    setSaving(true);
    try {
      const { token, uid, isFirebase, isValid } = await getSessionInfo();
      if (!isValid) {
        toast.error(t("Please sign in to save memories"));
        return;
      }

      if (!isUserProStatus(uid) && items.length >= FREE_MEMORY_LIMIT) {
        toast.error(
          lang === "ru"
            ? `На Free доступно до ${FREE_MEMORY_LIMIT} записей памяти. Подключите IGseek Pro для безлимитной облачной памяти.`
            : `Free includes up to ${FREE_MEMORY_LIMIT} saved memories. Upgrade to IGseek Pro for unlimited Cloud Memory.`,
        );
        window.dispatchEvent(new CustomEvent("igseek:open-subscription"));
        return;
      }

      if (isFirebase && uid) {
        const created = await createCloudMemory(uid, {
          content: finalContent,
          kind: draftKind || "other",
          attachment: draftAttachment || undefined,
        });
        if (created) {
          setItems((prev) => (prev.some((m) => m.id === created.id) ? prev : [created as Memory, ...prev]));
          setDraft("");
          setDraftAttachment(null);
          if (memFileInputRef.current) memFileInputRef.current.value = "";
          window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
          toast.success(t("Saved to memory"));
          return;
        }
        toast.error(t("Failed to save memory"));
        return;
      }

      const res = await fetch("/api/memory", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content: finalContent,
          kind: draftKind || "other",
          attachment: draftAttachment,
        }),
      });
      if (res.ok) {
        const j = (await res.json()) as { items: Memory[] };
        setItems(Array.isArray(j.items) ? j.items : []);
        setDraft("");
        setDraftAttachment(null);
        if (memFileInputRef.current) memFileInputRef.current.value = "";
        toast.success(t("Saved to memory"));
      } else {
        const errText = await res.text().catch(() => "");
        let msg = errText;
        try {
          msg = JSON.parse(errText)?.error || msg;
        } catch {}
        toast.error(msg || `${t("Failed to save memory")} (HTTP ${res.status})`);
      }
    } catch (e: any) {
      toast.error(e?.message || t("Failed to save memory"));
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.content.trim()) return;
    setSaving(true);
    try {
      const { token, uid, isFirebase, isValid } = await getSessionInfo();
      if (!isValid) return;

      if (isFirebase && uid) {
        const ok = await updateCloudMemory(uid, editing.id, { content: editing.content.trim() });
        if (ok) {
          setItems((prev) => prev.map((m) => (m.id === editing.id ? { ...m, content: editing.content.trim() } : m)));
          setEditing(null);
          window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
          toast.success(t("Saved"));
          return;
        }
        toast.error(t("Failed to update memory"));
        return;
      }

      const res = await fetch("/api/memory", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: editing.id, content: editing.content.trim() }),
      });
      if (res.ok) {
        const j = (await res.json()) as { items: Memory[] };
        setItems(Array.isArray(j.items) ? j.items : []);
        setEditing(null);
      } else {
        const errText = await res.text().catch(() => "");
        let msg = errText;
        try {
          msg = JSON.parse(errText)?.error || msg;
        } catch {}
        toast.error(msg || `${t("Failed to update memory")} (HTTP ${res.status})`);
      }
    } catch (e: any) {
      toast.error(e?.message || t("Failed to update memory"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    const prevItems = items;
    setItems((prev) => prev.filter((m) => m.id !== id));
    if (selectedId === id) setSelectedId(null);
    try {
      const { token, uid, isFirebase, isValid } = await getSessionInfo();
      if (!isValid) return;

      if (isFirebase && uid) {
        const ok = await deleteCloudMemory(id);
        if (!ok) {
          setItems(prevItems);
          toast.error(t("Failed to delete memory"));
        } else {
          window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
        }
        return;
      }

      const res = await fetch("/api/memory", {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        setItems(prevItems);
        const errText = await res.text().catch(() => "");
        let msg = errText;
        try {
          msg = JSON.parse(errText)?.error || msg;
        } catch {}
        toast.error(msg || `${t("Failed to delete memory")} (HTTP ${res.status})`);
      }
    } catch (e: any) {
      setItems(prevItems);
      toast.error(e?.message || t("Failed to delete memory"));
    }
  };

  const downloadMemAttachment = (att: MemoryAttachment) => {
    if (!att.dataUrl) return;
    const link = document.createElement("a");
    link.href = att.dataUrl;
    link.download = att.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        (m.attachment?.name && m.attachment.name.toLowerCase().includes(q)),
    );
  }, [items, query]);
  const selected = useMemo(() => items.find((m) => m.id === selectedId) ?? null, [items, selectedId]);

  const grouped = useMemo(
    () =>
      filtered.reduce<Record<string, Memory[]>>((acc, m) => {
        const k = m.kind || "other";
        (acc[k] ||= []).push(m);
        return acc;
      }, {}),
    [filtered],
  );

  return (
    <motion.div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-sm p-2 sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="relative flex h-[88vh] md:h-[84vh] w-full max-w-5xl flex-col md:flex-row overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
        initial={{ scale: 0.97, y: 10, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.97, y: 8, opacity: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex w-full md:w-[340px] lg:w-[360px] md:shrink-0 flex-col border-r border-border/80 bg-surface/60 ${
            selectedId ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/80 bg-surface-elevated text-brand">
                <NotebookText className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight leading-none text-foreground">{t("Memory")}</div>
                <div className="mt-1 text-[11px] font-mono text-muted-foreground tabular-nums">
                  {items.length} {t("entries")}
                </div>
              </div>
            </div>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
              aria-label={t("Close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="border-b border-border/70 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search memory")}
                className="w-full rounded-xl border border-border/80 bg-background pl-9 pr-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand/60 transition-colors"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-3">
            {loading ? (
              <div className="flex items-center gap-2 px-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("Loading memory")}
              </div>
            ) : filtered.length === 0 ? (
              <div className="mx-1 rounded-xl border border-dashed border-border/80 p-6 text-center">
                <BookOpen className="mx-auto h-6 w-6 text-muted-foreground/60" />
                <div className="mt-2 text-xs font-semibold text-foreground">{t("No memories yet")}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {t("IGseek will remember important facts about you from your conversations.")}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {Object.entries(grouped).map(([kind, list]) => {
                  const meta = KIND_LABELS[kind] ?? KIND_LABELS.other;
                  return (
                    <div key={kind}>
                      <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium text-muted-foreground">
                        <span className={meta.color}>{t(meta.label)}</span>
                        <span className="font-mono text-[10px] tabular-nums opacity-70">{list.length}</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {list.map((m) => {
                          const active = m.id === selectedId;
                          return (
                            <button
                              key={m.id}
                              onClick={() => setSelectedId(m.id)}
                              className={`group relative rounded-xl border px-3 py-2 text-left text-xs leading-snug transition-colors cursor-pointer ${
                                active
                                  ? "border-brand/50 bg-brand/10 text-foreground font-medium"
                                  : "border-transparent bg-transparent text-foreground/85 hover:bg-surface-elevated/80 hover:border-border/60"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="line-clamp-2 flex-1">{m.content}</span>
                                {m.attachment && (
                                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-brand mt-0.5" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {draftAttachment && (
            <div className="px-3 pt-2">
              <div className="flex items-center justify-between rounded-lg border border-brand/35 bg-brand/8 px-2.5 py-1.5 text-xs text-brand">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate text-[11px] font-semibold">{draftAttachment.name}</span>
                  {draftAttachment.size && (
                    <span className="text-[10px] font-mono opacity-75 tabular-nums">({Math.round(draftAttachment.size / 1024)} KB)</span>
                  )}
                </div>
                <button
                  onClick={() => setDraftAttachment(null)}
                  className="p-0.5 hover:opacity-80 cursor-pointer"
                  title={t("Remove attachment")}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="border-t border-border/70 bg-background/70 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-muted-foreground font-medium">{t("Category")}</label>
              <select
                value={draftKind}
                onChange={(e) => setDraftKind(e.target.value)}
                className="rounded-lg border border-border/80 bg-surface px-2 py-1 text-[11px] font-medium text-foreground focus:outline-none focus:border-brand/60 cursor-pointer"
              >
                {Object.entries(KIND_LABELS).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {t(meta.label)}
                  </option>
                ))}
              </select>
            </div>
            <input
              ref={memFileInputRef}
              type="file"
              onChange={handleMemFileChange}
              className="hidden"
            />
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => memFileInputRef.current?.click()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-surface text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                title={t("Attach file to memory")}
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <textarea
                ref={memDraftRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onInput={syncMemDraftHeight}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!saving && (draft.trim() || draftAttachment)) {
                      void addMemory();
                    }
                  }
                }}
                rows={1}
                placeholder={t("Add a memory or text…")}
                className="flex-1 min-h-[36px] min-w-0 resize-none overflow-hidden rounded-xl border border-border/80 bg-surface px-3 py-2 text-xs leading-5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand/60"
              />
              <button
                onClick={addMemory}
                disabled={saving || (!draft.trim() && !draftAttachment)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 dark:bg-[var(--brand)] text-white hover:opacity-90 disabled:opacity-45 transition-opacity cursor-pointer"
                title={t("Save")}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        <div
          className={`flex-1 flex-col bg-background ${
            selectedId ? "flex" : "hidden md:flex"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border/70 px-4 sm:px-6 py-3.5">
            <div className="flex items-center gap-2">
              {selectedId && (
                <button
                  onClick={() => setSelectedId(null)}
                  className="md:hidden mr-1 flex h-7 w-7 items-center justify-center rounded-lg border border-border/70 text-muted-foreground hover:text-foreground cursor-pointer"
                  title={t("Back")}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}
              <span className="text-sm font-semibold tracking-tight text-foreground">
                {selected ? t("Memory entry") : t("Memory summary")}
              </span>
            </div>
            {selected && (
              <button
                onClick={() => setSelectedId(null)}
                className="hidden md:inline-flex items-center gap-1 rounded-lg border border-border/80 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
              >
                ← {t("Back to overview")}
              </button>
            )}
            {!selected && (
              <button
                onClick={onClose}
                className="md:hidden flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface-elevated cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <AnimatePresence mode="wait">
              {selected ? (
                <motion.div
                  key={selected.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="mx-auto max-w-xl"
                >
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className={`font-semibold ${KIND_LABELS[selected.kind]?.color ?? "text-brand"}`}>
                      {t(KIND_LABELS[selected.kind]?.label ?? selected.kind)}
                    </span>
                    <span>·</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {new Date(selected.created_at).toLocaleDateString(localeFor(lang))}
                    </span>
                  </div>

                  {editing?.id === selected.id ? (
                    <textarea
                      value={editing.content}
                      onChange={(e) => setEditing({ id: selected.id, content: e.target.value })}
                      rows={5}
                      className="mt-4 w-full resize-none rounded-xl border border-brand/50 bg-surface p-4 text-[15px] leading-relaxed text-foreground focus:outline-none focus:border-brand"
                      autoFocus
                    />
                  ) : (
                    <p className="mt-4 rounded-xl border border-border/80 bg-surface/60 p-5 text-[15px] leading-relaxed text-foreground whitespace-pre-wrap">
                      {selected.content}
                    </p>
                  )}

                  {selected.attachment && (
                    <div className="mt-4 rounded-xl border border-border/80 bg-surface/60 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Paperclip className="h-4 w-4 text-brand shrink-0" />
                          <span className="text-xs font-semibold text-foreground truncate">{selected.attachment.name}</span>
                          {selected.attachment.size && (
                            <span className="text-[11px] font-mono text-muted-foreground shrink-0 tabular-nums">
                              ({Math.round(selected.attachment.size / 1024)} KB)
                            </span>
                          )}
                        </div>
                        {selected.attachment.dataUrl && (
                          <button
                            onClick={() => downloadMemAttachment(selected.attachment!)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-border/80 px-2.5 py-1 text-xs font-medium text-brand hover:bg-surface-elevated transition-colors cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" /> {t("Download")}
                          </button>
                        )}
                      </div>

                      {selected.attachment.dataUrl?.startsWith("data:image/") && (
                        <div className="mt-3 max-h-56 overflow-hidden rounded-lg border border-border/60">
                          <img
                            src={selected.attachment.dataUrl}
                            alt={selected.attachment.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}

                      {selected.attachment.textContent && (
                        <div className="mt-3 rounded-lg border border-border/70 bg-surface-elevated p-3 text-[11px] font-mono leading-relaxed text-foreground/85 max-h-40 overflow-y-auto whitespace-pre-wrap">
                          {selected.attachment.textContent}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex items-center gap-2">
                    {editing?.id === selected.id ? (
                      <>
                        <button
                          onClick={saveEdit}
                          disabled={saving}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-[var(--brand)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
                        >
                          <Save className="h-3.5 w-3.5" /> {t("Save")}
                        </button>
                        <button
                          onClick={() => setEditing(null)}
                          className="rounded-lg border border-border/80 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                        >
                          {t("Cancel")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => setEditing({ id: selected.id, content: selected.content })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" /> {t("Edit")}
                        </button>
                        <button
                          onClick={() => remove(selected.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-surface px-3 py-1.5 text-xs font-medium text-destructive hover:border-destructive/40 hover:bg-destructive/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {t("Forget")}
                        </button>
                      </>
                    )}
                  </div>

                  <p className="mt-8 rounded-xl border border-dashed border-border/70 p-4 text-xs leading-relaxed text-muted-foreground">
                    {t("This fact and its attachment are automatically loaded into IGseek's context when relevant to your next message.")}
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="summary"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="mx-auto max-w-2xl"
                >
                  <h2 className="text-xl font-semibold tracking-tight text-foreground">{t("What IGseek knows about you")}</h2>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {t("A living notebook. Facts and attachments are added, updated and forgotten as we talk.")}
                  </p>

                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {Object.entries(grouped).length === 0 && !loading && (
                      <div className="col-span-full rounded-xl border border-dashed border-border/70 p-8 text-center text-xs text-muted-foreground">
                        {t("Chat with IGseek — memories will appear here automatically.")}
                      </div>
                    )}
                    {Object.entries(grouped).map(([kind, list]) => {
                      const meta = KIND_LABELS[kind] ?? KIND_LABELS.other;
                      return (
                        <div
                          key={kind}
                          className="group rounded-xl border border-border/80 bg-surface/60 p-4 transition-colors hover:border-brand/40"
                        >
                          <div className="flex items-center justify-between">
                            <div className={`text-xs font-semibold ${meta.color}`}>
                              {t(meta.label)}
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground tabular-nums">{list.length}</div>
                          </div>
                          <ul className="mt-3 space-y-2">
                            {list.slice(0, 4).map((m) => (
                              <li key={m.id}>
                                <button
                                  onClick={() => setSelectedId(m.id)}
                                  className="line-clamp-2 text-left text-xs leading-snug text-foreground/85 hover:text-brand transition-colors cursor-pointer"
                                >
                                  {m.content}
                                </button>
                              </li>
                            ))}
                            {list.length > 4 && (
                              <li className="text-[11px] font-mono text-muted-foreground tabular-nums">
                                +{list.length - 4} {t("more")}
                              </li>
                            )}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
