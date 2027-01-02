import {admitTool,displayToolPlan,tierNotice} from "@/lib/tool-tier-ui";
import {interactiveFeatureIntent} from "@/lib/interactive-feature-intent";
import { CreatorPersonalizationContext, useVerifiedCreatorPersonalization } from "@/components/creator/CreatorCustomization";
import { TabRecommendationCard } from "@/components/workspace/TabRecommendationCard";
import { readTabRecommendation, type TabRecommendation } from "@/lib/tab-recommendation";
import { engineDocsQuery } from "@/lib/engine-build-tools";
import { applyEngineVisualEdit, ENGINE_VISUAL_EDIT_INSTRUCTION, prepareEngineVisualEdit, visualEditRequest, type EnginePreviewSelection } from "@/lib/engine-visual-edit";
import { fetchChat } from "@/lib/background-chat-client";
import { EngineBuildTools } from "@/components/workspace/EngineBuildTools";
import { canSelectModelChoice, FREEDOM_PROFILE, freedomReplyProfile, resolveModelChoice } from "@/lib/model-choice";
import { LocalFeaturePanel } from "@/components/workspace/LocalFeaturePanel";
import { localFeatureIntent, canonDialogueSources, canonEngineSources, type LocalFeature } from "@/lib/local-feature-intent";
import { compoundToolIntent } from "@/lib/compound-tool-turn";
import { readActiveChatSession, writeActiveChatSession } from "@/lib/active-chat-session";
import { isInteractiveFeatureLanguage } from "@/lib/interactive-feature-intent";
import { createWorkspaceFileReceiver, selectFileOwner } from "@/lib/workspace-file-client";
import { WORKSPACE_FILE_EVENT } from "@/lib/workspace-file";
import { ArtifactCard } from "@/components/workspace/ArtifactCard";
import type { CastCardContext } from "@/components/workspace/CastCard";
import { guidedGoal, isGuidedRequest } from "@/lib/guided-choices";
import { isGuidedHistoryText, requestGuidedRoot } from "@/lib/guided-client";
import { forgetGuided, guidedSlot, registerGuidedRoot } from "@/lib/guided-tree";
import { castIntent } from "@/lib/cast-intent";
import { isCastText, CAST_LIMITS } from "@/lib/cast-contract";
import type { ImportSpaceChat } from "@/components/space/SpaceMarket";
import { acquisitionBranchId, acquisitionOfThread, openAcquiredChat } from "@/lib/space-chat-import";
import type { SpacePublicationDraft } from "@/components/space/SpaceView";
import { buildSpaceAppSnapshot, buildSpaceChatSnapshot, buildSpaceImageSnapshot } from "@/lib/space-source-draft";
import { readArtifactFrame, type Artifact } from "@/lib/artifact-payload";
import { VECTOR_ANIMATION_LANGUAGE } from "@/lib/vector-animation";
import { discardWorkspaceZipsExcept, readWorkspaceZipFrame } from "@/lib/workspace-zip-client";
import { ZIP_FRAME_EVENT } from "@/lib/workspace-zip";
import { downloadBrowserFile } from "@/lib/download-browser-file";
import { generatedPictureFile, saveChatFile } from "@/lib/save-chat-file";
import * as MessagePopover from "@radix-ui/react-popover";
import { ActionMenuContent, type WorkspaceAction } from "@/components/workspace/ActionMenu";
import * as MemoryDialog from "@radix-ui/react-dialog";
import { AssistantWorkspace } from "@/components/assistant/AssistantWorkspace";
import { AssistantFoxMascot, type FoxActivityState } from "@/components/assistant/AssistantFoxMascot";
import { FoxTasksDialog } from "@/components/assistant/FoxTasksDialog";
import { isWorkspaceTarget, validateWorkspaceSearch, workspaceHref, type AssistantWorkspaceMode, type WorkspaceTab as TabId, type WorkspaceTarget } from "@/lib/workspace-navigation";
import type { AssistantThread } from "@/lib/assistant-threads";
import { ChatFindBar, chatFindTitle, type ChatFindHandle } from "@/components/workspace/ChatFindBar";
import { splitUserContent, historyFiles } from "@/lib/drawer-history";
import { validateWorkspaceAction, busySlots } from "@/lib/workspace-action";
import { GitHubLookup } from "@/components/plugins/GitHubLookup";
import { DeepResearchAddon, startDeepResearch } from "@/components/research/DeepResearchAddon";
import { researchEnabled } from "@/lib/research-notebook";
import { chatWithGitHub } from "@/lib/github-agent";
import { backgroundRunning, backgroundStatus, cancelBackgroundChat, forgetBackgroundJob, watchBackgroundRecovery, saveBackgroundLocalResult, type BackgroundState } from "@/lib/background-chat-client";
import { readBrowserPreview, type BrowserPreview } from "@/lib/browser-preview";
import { AssistantBrowserPreview } from "@/components/assistant/AssistantBrowserPreview";
import { githubLookup } from "@/lib/github-read";
import { recoverCloudWrites, subscribeCloudProfile } from "@/lib/sync-repair";
import { takeWelcomeDraft } from "@/lib/launch";
import { Switch } from "@/components/ui/switch";
import { CameraCapture, openCamera } from "@/components/workspace/CameraCapture";
import { TrailerDialog } from "@/components/Trailer";
import { NotificationPermissionPrompt } from "@/components/NotificationPermissionPrompt";
import { HomeAssistOverlay } from "@/components/assistant/HomeAssistOverlay";
import { NewChatWelcome } from "@/components/workspace/NewChatWelcome";
import { LayoutPicker, SignatureNotice } from "@/components/workspace/LayoutPicker";
import type { NewChatLayout } from "@/lib/chat-layout";
import { NewChatSetting, useNewChatLayout } from "@/components/workspace/NewChatSetting";
import { PluginsView } from "@/components/plugins/PluginsView";
import { buildCustomSkillsPromptForMessage } from "@/lib/custom-skills";
import { getGitHubConnection, isPluginInstalled } from "@/lib/plugins-store";
import { microphoneMessage, requestMicrophone } from "@/lib/microphone";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { WorkspaceDrawer } from "@/components/workspace/WorkspaceDrawer";
import { NewWorkspaceDrawer } from "@/components/workspace/NewWorkspaceDrawer";
import { ReplyRevisionLab } from "@/components/workspace/ReplyRevisionLab";
import type { PlaybookStepInput } from "@/lib/playbook";
import { isRevisionText, MAX_REVISION_QUESTION, MAX_REVISION_ORIGINAL, type RevisionCase } from "@/lib/revision-check";
import { EditDestinationDialog } from "@/components/workspace/EditDestinationDialog";
import { BranchFailure, prepareEditBranch, persistGuestBranch, type EditBranch } from "@/lib/chat-edit-branch";
import { ActionMenu, Composer, Header, More, SearchField, SettingsView, Welcome, type Destination } from "@/components/workspace/WorkspaceShell";
import {
  CircleUserRound,
  MousePointer2,
  SlidersHorizontal,
  Share2,
  EllipsisVertical,
  FolderClosed,
  GitBranch,
  LayoutGrid,
  List,
} from "lucide-react";
import { Suspense, lazy, useCallback, createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { makeT, localeFor, readStoredLang, syncDocumentLang, useLang, type LangCode as I18nLang } from "@/lib/i18n";
import { useAutoResizeTextarea } from "@/hooks/useAutoResizeTextarea";
import { useVoiceInput } from "@/hooks/useVoiceInput";

import { firebaseClient as supabase, readLocalCollection, getDeletedDocIds, isEmbeddedWebView, waitForAuthProfileSetup } from "@/lib/firebase-service";
import { auth as subscriptionFirebaseAuth } from "@/lib/firebase";
import { creatorRequest, CreatorRequestError, isCurrentCreatorOwner } from "@/components/creator/creator-request";
import { origin14ToolActions } from "@/components/workspace/origin14-tool-actions";
import { verifiedOriginToolBadge } from "@/lib/origin14-tool-catalog";
import { origin14Status, origin14Reply } from "@/lib/origin14-client";
import { origin9MilanStatus, origin9MilanReply } from "@/lib/origin9-milan-client";
import { originHistory, ORIGIN_MODEL_ID, ORIGIN14_MODEL_ID, ORIGIN9_MILAN_MODEL_ID } from "@/lib/origin-chat-history";
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
import { lovable } from "@/integrations/lovable";
import { AuthCard } from "@/components/auth/AuthCard";
import { LegalDocModal, type LegalDocType } from "@/components/auth/LegalDocModal";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import { sanitizeErrorForUser } from "@/lib/error-sanitizer";
import {photoPolicyCopy} from "@/lib/photo-policy-copy";
import { useTheme, useAccent, applyAccent, applyCustomAccentHex, getStoredCustomAccentHex, getStoredTheme, getStoredAccent, ACCENT_PRESETS, type AccentId } from "@/lib/theme";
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
  readCachedChatMessages,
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
  applyServerPhotoUsage,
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
const TeachbackStudio = lazy(() => import("@/components/workspace/TeachbackStudio"));
const PlaybookStudio = lazy(() => import("@/components/workspace/PlaybookStudio"));
const AssistantPanel = lazy(() => import("@/components/assistant/AssistantPanel"));
const AssistantChatView = lazy(() => import("@/components/assistant/AssistantChatView").then((m) => ({ default: m.AssistantChatView })));
const SpaceView = lazy(() => import("@/components/space/SpaceView").then((m) => ({ default: m.SpaceView })));
import { isApkRuntime, markRuntimeReady } from "@/lib/app-runtime";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { WorkspaceShortcuts } from "@/components/workspace/WorkspaceShortcuts";
import { SkillsCatalog } from "@/components/workspace/SkillsCatalog";
import { readApiError, readApiJson, apiErrorMessage } from "@/lib/api-response";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { dismissChatKeyboard, isComposingTextareaKey, shouldSubmitTextareaOnEnter } from "@/lib/chat-composer-motion";
import { WebImageCard, type WebImagePayload } from "@/components/workspace/WebImageCard";
import { WorkspaceState } from "@/components/workspace/WorkspaceState";
import { BorderBeam } from "@/components/premium/PremiumPrimitives";
import { CornerBrackets, ScanlineBeam } from "@/components/premium/KineticEffects";
import { ApkSettingsScreen } from "@/components/apk/ApkSettingsScreen";
import { AccountSettingsScreen } from "@/components/account/AccountSettingsScreen";
import {CreatorLoginPrompts} from "@/components/creator/CreatorConsent";
import { AssistantAppearanceSetting } from "@/components/assistant/AssistantAppearanceSetting";
import { ApkModelAgentSheet, type EffortLevel } from "@/components/apk/ApkModelAgentSheet";

const TContext = createContext<(k: string) => string>((k) => k);
const useT = () => useContext(TContext);

import {
  ArrowUp,
  ArrowDown,
  Maximize2,
  Sparkles,
  Users,
  Image as ImageIcon,
  Plus,
  Search,
  MessageSquare,
  BarChart3,
  Compass,
  Bookmark,
  Layers,
  Library,
  ChevronDown,
  ChevronLeft,
  Globe,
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
  Copy,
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
  Volume2,
  Palette,
  Upload,
  Cloud,
  CloudOff,
  Crown,
  Bell,
  History as HistoryIcon,
  Film,
  HardDriveDownload,
} from "lucide-react";
import { AssistantMarkdown } from "@/components/workspace/AssistantMarkdown";
import "katex/dist/katex.min.css";
import { SseDecoder, readTextDelta } from "@/lib/sse-decoder";
import { recentTurns } from "@/lib/chat-window";
import { applyActivityFrame, settleActivities, type ToolActivity } from "@/lib/tool-activity";
import { ToolProgress, toolActivityTitle } from "@/components/workspace/ToolProgress";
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
  handleNotificationFrame,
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
import { VideoStudioModal } from "@/components/video/VideoStudioModal";
import { hasDeviceBridge } from "@/lib/device";
import { SpeechLanguage } from "@/components/SpeechLanguage";
import { replyLocale, speechPreference } from "@/lib/speech-locale";
import { readReplySpeechRate } from "@/lib/reply-speech-rate";
import { ReplySpeechRate } from "@/components/workspace/ReplySpeechRate";
import { WaveLiveCall } from "@/components/wave/WaveLiveCall";
import { LocalModelsView } from "@/components/local/LocalModelsView";
import { parseEngineFileBlocks } from "@/lib/engine-file-blocks";
const EnginePreviewFrame = lazy(() => import("@/components/workspace/EnginePreviewFrame"));

export const Route = createFileRoute("/app")({
  validateSearch: validateWorkspaceSearch,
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

const navPrimary: { id: TabId; icon: typeof MessageSquare; label: string }[] = [
  { id: "chat", icon: MessageSquare, label: "Chat" },
  { id: "space", icon: Globe, label: "Space" },
  { id: "library", icon: Library, label: "Library" },
  { id: "saved", icon: Bookmark, label: "Saved" },
  { id: "engine", icon: Code2, label: "Engine" },
  { id: "wave", icon: AudioLines, label: "Wave" },
  { id: "local", icon: HardDriveDownload, label: "Local" },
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

type GeneratedImage = {
  id: string;
  title: string;
  prompt: string;
  description?: string;
  dataUrl: string;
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
  browserPreview?: BrowserPreview;
  backgroundStatus?: BackgroundState;
  backgroundDeadline?: string;
  backgroundPosition?: number;
  backgroundSaveFailed?: boolean;
  backgroundLocalSaved?: boolean;
  activities?: ToolActivity[];
  stopped?: boolean;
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
  tabTransitions?: TabRecommendation[];
  limitCooldown?: LimitCooldownPayload;
};

// Only current, ordinary text is eligible; never pass activities, variant history,
// hidden reasoning, linked targets or attachments to an AIR revision.
const revisionEligibility = new WeakMap<ChatMessage, boolean>();
function isRevisionMessage(m: ChatMessage | undefined, role: ChatMessage["role"]) {
  if (!m || m.role !== role) return false;
  const known = revisionEligibility.get(m); if (known !== undefined) return known;
  const ok = isRevisionText(m.content, role === "user" ? MAX_REVISION_QUESTION : MAX_REVISION_ORIGINAL) &&
    !/<!--|<\/?[A-Za-z][^>]*>|!?\[[^\]\n]*\]\s*[([]|^\s*\[[^\]]+\]:/m.test(m.content) &&
    !m.stopped && !m.limitCooldown && !m.imageFallbackNotice && !m.pendingImage && !m.browserPreview &&
    !m.artifacts?.length && !m.images?.length && !m.webImages?.length && !m.refusals?.length &&
    !m.calendarEvents?.length && !m.taskEvents?.length && !m.gmailEvents?.length && !m.notifications?.length &&
    !m.tabTransitions?.length && !m.memorySaved && !m.activities?.length &&
    (!m.backgroundStatus || m.backgroundStatus === "complete") && !/^⚠(?:️)?\s/u.test(m.content);
  revisionEligibility.set(m, ok); return ok;
}
const GUEST_ID = "guest";
const EMPTY_ASSISTANT_THREADS: AssistantThread[] = [];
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
  // Keep the pairing code in this route's memory across sign-in, never in storage
  // or a query string. Merely opening a QR cannot pair or send anything.
  const [devicePairCode, setDevicePairCode] = useState("");
  useEffect(() => {
    const takeCode = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#device-pair=")) return;
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setDevicePairCode(/^#device-pair=([0-9]{8})$/.exec(hash)?.[1] || "");
    };
    takeCode();
    window.addEventListener("hashchange", takeCode);
    return () => window.removeEventListener("hashchange", takeCode);
  }, []);
  const [engineDraft, setEngineDraft] = useState("");
  const [skillsOpen, setSkillsOpen] = useState(false);
  useKeyboardViewport();
  const [user, setUser] = useState<User>(null);
  const creatorPersonalization = useVerifiedCreatorPersonalization(user?.id);
  const [spaceDraft, setSpaceDraft] = useState<{owner:string; draft:SpacePublicationDraft} | null>(null);
  // A publication preview is ephemeral and scoped to the current account.
  useEffect(() => { setSpaceDraft(prev => prev?.owner === user?.id ? prev : null); }, [user?.id]);
  const isGuest = user?.id === GUEST_ID;
  const { value: chatLayout, select: chooseLayout, fromProfile: readChatLayout } = useNewChatLayout(user?.id);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [videoStudioOpen, setVideoStudioOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("assistant") === "1" && params.get("tab") !== "flow" && params.get("mode") !== "plans";
  });
  useEffect(() => {
    const openAssistant = () => {
      if (!user || isGuest) setAuthOpen(true);
      else setAssistantOpen(true);
    };
    window.addEventListener("igseek:open-assistant", openAssistant);
    return () => window.removeEventListener("igseek:open-assistant", openAssistant);
  }, [user, isGuest]);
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
  const [subscriptionSnapshot, setSubscriptionSnapshot] = useState<{uid:string|null;state:ClientSubscriptionState}>({uid:null,state:DEFAULT_FREE_SUBSCRIPTION});
  const subscriptionState=subscriptionSnapshot.uid===user?.id && !isGuest
    ? subscriptionSnapshot.state : DEFAULT_FREE_SUBSCRIPTION;
  const [showRegProOffer, setShowRegProOffer] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryPulse, setMemoryPulse] = useState(0);
  const router = useRouter();
  const search = Route.useSearch();
  const tab: TabId = search.tab === "flow" ? "assistant" : search.tab ?? (search.assistant === 1 ? "assistant" : "chat");
  const [foxControlsHost, setFoxControlsHost] = useState<HTMLDivElement | null>(null);
  const [foxActivity, setFoxActivity] = useState<{state: FoxActivityState; detail: string}>({state: "idle", detail: ""});
  const [foxTasksOpen, setFoxTasksOpen] = useState(false);
  const [liveFlowTaskId, setLiveFlowTaskId] = useState<string | null>(null);
  const [requestedFlowTask, setRequestedFlowTask] = useState<{ uid: string; id: string } | null>(null);
  const foxTrigger = useRef<HTMLButtonElement | null>(null);
  const foxUid = !isGuest && user?.id && subscriptionFirebaseAuth.currentUser?.uid === user.id ? user.id : null;
  const openFoxTasks = useCallback(() => {
    const active = document.activeElement;
    foxTrigger.current = active instanceof HTMLButtonElement && active.hasAttribute("data-fox-task-trigger")
      ? active : document.querySelector<HTMLButtonElement>("[data-fox-task-trigger]");
    setFoxTasksOpen(true);
  }, []);
  const assistantMode = search.tab === "flow" || (tab === "assistant" && search.mode === "plans") ? "plans" : "conversation";
  const showAssistantFox = tab === "assistant";
  useEffect(() => {
    if (!showAssistantFox) {
      setFoxTasksOpen(false);
      setFoxActivity({state: "idle", detail: ""});
    }
  }, [showAssistantFox]);
  useEffect(() => {
    // Links may still open the pairing dialog directly. A code is not approval.
    if (showAssistantFox && devicePairCode) openFoxTasks();
  }, [showAssistantFox, devicePairCode, openFoxTasks, user?.id]);
  const setTab = useCallback((target: WorkspaceTarget, mode: AssistantWorkspaceMode = "conversation") => {
    const href = workspaceHref(window.location.href, target, mode);
    if (href !== window.location.pathname + window.location.search + window.location.hash) router.history.push(href);
  }, [router]);
  const openFoxPlan = useCallback((taskId?: string) => {
    if (!foxUid) { setAuthOpen(true); return; }
    if (taskId) setRequestedFlowTask({ uid: foxUid, id: taskId });
    else setRequestedFlowTask(null);
    setFoxTasksOpen(false);
    setTab("assistant", "plans");
  }, [foxUid, setTab]);
  useEffect(() => {
    if (search.tab === "flow") router.history.replace(workspaceHref(window.location.href, "flow"));
  }, [search.tab, router]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [railHidden, setRailHidden] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [welcomeCards, setWelcomeCards] = useState(() => {
    try { return localStorage.getItem("igseek:apk:welcomeCards") !== "0"; } catch { return true; }
  });
  const apkRuntime = isApkRuntime();
  useEffect(() => {
    const applySavedLayout = () => {
      try {
        document.documentElement.classList.toggle("apk-compact-messages", window.localStorage.getItem("igseek:apk:compactDensity") === "1");
      } catch {}
    };
    const onPreferenceChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string; value?: boolean }>).detail;
      if (detail?.key === "welcomeCards") setWelcomeCards(Boolean(detail.value));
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

  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useTheme();
  const [accent, setAccent] = useAccent();
  const [needsAccentOnboarding, setNeedsAccentOnboarding] = useState(false);
  const pendingOnboardingUidRef = useRef<string | null>(null);
  const [lang, setLang] = useState<LangCode>(readStoredLang);
  const displayPlan=displayToolPlan(!user || isGuest,subscriptionState.isPro,Boolean(subscriptionState.isUltra));
  const requireTool=(feature:string)=>admitTool(displayPlan,feature,lang,notice=>{
    toast.info(notice);openProfileTab("subscription");
  });
  const [langOpen, setLangOpen] = useState(false);
  const [model, setModel] = useState<ModelId>("instinct");
  const [originAccess,setOriginAccess]=useState<string|null>(null);
  const [originAccount,setOriginAccount]=useState<string|null>(null);
  const originAvailable=!!user && originAccess===user.id && !isGuest && tab==="chat";
  const origin9Selected=originAvailable && originAccount===user?.id;
  const [origin14Access,setOrigin14Access]=useState<{uid:string;configured:boolean}|null>(null);
  const [origin14Account,setOrigin14Account]=useState<string|null>(null);
  const origin14Authorized=!!user&&origin14Access?.uid===user.id&&!isGuest&&tab==="chat";
  const origin14Available=origin14Authorized&&origin14Access?.configured===true;
  // Retain a selected but unavailable model so requests cannot silently fall back.
  const origin14Selected=!!user&&origin14Account===user.id&&!isGuest&&tab==="chat";
  // Separate temporary preview: never swap its provider into legacy 9B or 14B.
  const [origin9MilanAccess,setOrigin9MilanAccess]=useState<{uid:string;configured:boolean}|null>(null);
  const [origin9MilanAccount,setOrigin9MilanAccount]=useState<string|null>(null);
  const origin9MilanAuthorized=!!user&&origin9MilanAccess?.uid===user.id&&!isGuest&&tab==="chat";
  const origin9MilanAvailable=origin9MilanAuthorized&&origin9MilanAccess?.configured===true;
  // Selection survives a failed status/auth check until an explicit model switch.
  // This is intentional: never silently submit a preview turn to any fallback provider.
  const origin9MilanSelected=!!user&&origin9MilanAccount===user.id&&!isGuest&&tab==="chat";
  const originToolPreviewSelected=origin14Selected||origin9MilanSelected;
  const originSelected=origin9Selected||originToolPreviewSelected;
  useEffect(()=>{
    const uid=user?.id;
    setOrigin9MilanAccess(prev=>prev?.uid===uid?prev:null);
    setOrigin9MilanAccount(prev=>prev===uid?prev:null);
    if(!uid||isGuest)return;
    const abort=new AbortController();let revision=0;
    const stop=subscriptionFirebaseAuth.onAuthStateChanged(account=>{
      const check=++revision;
      if(account?.uid!==uid||account.isAnonymous){setOrigin9MilanAccess(null);return;}
      void origin9MilanStatus(uid,abort.signal)
        .then(r=>{if(check===revision&&!abort.signal.aborted&&isCurrentCreatorOwner(uid))setOrigin9MilanAccess(r);})
        .catch(()=>{if(check===revision&&!abort.signal.aborted)setOrigin9MilanAccess(null);});
    });
    return()=>{abort.abort();stop();};
  },[user?.id,isGuest]);
  useEffect(()=>{
    const uid=user?.id;
    setOrigin14Access(prev=>prev?.uid===uid?prev:null);
    setOrigin14Account(prev=>prev===uid?prev:null);
    if(!uid||isGuest)return;
    const abort=new AbortController();
    const stop=subscriptionFirebaseAuth.onAuthStateChanged(account=>{
      if(account?.uid!==uid||account.isAnonymous){setOrigin14Access(null);return;}
      void origin14Status(uid,abort.signal)
        .then(r=>{if(!abort.signal.aborted&&isCurrentCreatorOwner(uid))setOrigin14Access(r);})
        .catch(()=>{if(!abort.signal.aborted)setOrigin14Access(null);});
    });
    return()=>{abort.abort();stop();};
  },[user?.id,isGuest]);
  useEffect(()=>{
    const uid=user?.id;
    setOriginAccess(prev=>prev===uid?prev:null);
    setOriginAccount(prev=>prev===uid?prev:null);
    if(!uid||isGuest)return;
    const abort=new AbortController();
    const stop=subscriptionFirebaseAuth.onAuthStateChanged(account=>{
      if(account?.uid!==uid||account.isAnonymous){setOriginAccess(null);setOriginAccount(null);return;}
      void creatorRequest(uid,"/api/chat?purpose=origin-lab",{method:"POST",body:{action:"status"},signal:abort.signal})
        .then(raw=>{const r=raw as {ok?:boolean;model?:string;configured?:boolean};if(!abort.signal.aborted&&isCurrentCreatorOwner(uid)){setOriginAccess(r.ok&&r.model===ORIGIN_MODEL_ID&&r.configured?uid:null);}})
        .catch(()=>{if(!abort.signal.aborted){setOriginAccess(null);setOriginAccount(null);}});
    });
    return()=>{abort.abort();stop();};
  },[user?.id,isGuest]);
  const [modelChoice, setModelChoice] = useState(() => {
    try { return localStorage.getItem("igseek:ultra_model") ?? ""; } catch { return ""; }
  });
  const { ultraModel, freedomSelected } = resolveModelChoice(modelChoice);
  useEffect(() => {
    if (!freedomSelected) return;
    // The server shares this operation with the first turn if it arrives early.
    void fetch("/api/chat?purpose=freedom-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ replyProfile: "freedom" }),
    }).then(response => {
      if (!response.ok) console.warn("[freedom] initialization unavailable", response.status);
    }).catch(() => console.warn("[freedom] initialization offline"));
  }, [freedomSelected]);
  const modelName = MODELS.find(item => item.id === model)?.name ?? "IGseek";
  const modelLabel = origin9MilanSelected ? "IGseek Origin 9B · V5" : origin14Selected ? "IGseek Origin 14B · V1" : origin9Selected ? "IGseek Origin 9B" : freedomSelected ? FREEDOM_PROFILE.name : modelName;
  const selectModelChoice = (next: string) => {
    if (!canSelectModelChoice(next, subscriptionState.isUltra)) return;
    setOriginAccount(null);
    setOrigin14Account(null);
    setOrigin9MilanAccount(null);
    setModelChoice(next);
    try { localStorage.setItem("igseek:ultra_model", next); } catch {}
  };
  const [effort, setEffortState] = useState<EffortLevel>(() => {
    if (typeof window === "undefined") return "low";
    const saved = window.localStorage.getItem("igseek:effort");
    return saved === "none" || saved === "minimal" || saved === "low" || saved === "medium" || saved === "high" || saved === "xhigh"
      ? saved
      : "low";
  });
  const setEffort = (next: EffortLevel) => {
    setEffortState(next);
    try { window.localStorage.setItem("igseek:effort", next); } catch {}
  };
  const [agent, setAgent] = useState<AgentId>("universal");
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [homeAssistOpen, setHomeAssistOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return params.get("assist") === "1" || params.get("overlay") === "1" || window.location.hash === "#assist";
  });
  useEffect(() => {
    const openAssist = () => setHomeAssistOpen(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === "Space") {
        e.preventDefault();
        setHomeAssistOpen((prev) => !prev);
      }
    };
    window.addEventListener("igseek:open-home-assist", openAssist);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("igseek:open-home-assist", openAssist);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  useEffect(() => { discardWorkspaceZipsExcept(user?.id); selectFileOwner(user?.id); }, [user?.id]);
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
        backgroundDispatched?:boolean;
        backgroundOwner?:string;
        ownerId?:string;
      }
    >
  >(new Map());
  const activeChatReceiptRef = useRef<PromptReceipt | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [camera, setCamera] = useState<Promise<MediaStream> | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const [chatFeed, setChatFeed] = useState<HTMLDivElement | null>(null);
  const lastChatScrollTop = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const chatFindRef = useRef<ChatFindHandle>(null);
  const stickToBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [activeChatId, setActiveChatIdState] = useState<string | null>(null);
  const restoredChatOwner = useRef<string|null>(null);
  const [loadingChatId,setLoadingChatId]=useState<string|null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const ownerRef = useRef<string|null>(user?.id??null);
  ownerRef.current=user?.id??null;
  const selectionRef=useRef({ownerId:null as string|null,chatId:null as string|null,generation:0});
  const [selectionGeneration,setSelectionGeneration]=useState(0);
  const [historySelection,setHistorySelection]=useState<string|null>(null);
  const [historyUnavailable,setHistoryUnavailable]=useState(false);
  const selectionCurrent=(owner:string,chatId:string,generation:number)=>
    ownerRef.current===owner && selectionRef.current.ownerId===owner &&
    selectionRef.current.chatId===chatId && selectionRef.current.generation===generation;
  const setActiveChatId = (id:string|null,history=false) => {
    const owner=user?.id??null;
    selectionRef.current={ownerId:owner,chatId:id,generation:selectionRef.current.generation+1};
    activeChatIdRef.current=id;
    setSelectionGeneration(selectionRef.current.generation);
    setHistorySelection(history?id:null);
    setHistoryUnavailable(false);
    setLoadingChatId(history?id:null);
    if(owner){restoredChatOwner.current=owner;writeActiveChatSession(window.sessionStorage,owner,id);}
    else if(!id)writeActiveChatSession(window.sessionStorage,"",null);
    setActiveChatIdState(id);
  };
  useEffect(() => {
    setShowScrollToBottom(false);
  }, [activeChatId, tab]);
  useLayoutEffect(()=>{
    const owner=user?.id??null;
    if(selectionRef.current.ownerId===owner)return;
    const previous=selectionRef.current;
    selectionRef.current={ownerId:owner,chatId:null,generation:previous.generation+1};
    activeChatIdRef.current=null;
    setSelectionGeneration(selectionRef.current.generation);
    setActiveChatIdState(null);setHistorySelection(null);setLoadingChatId(null);
    setHistoryUnavailable(false);setMessages([]);setInput("");setAttachments([]);
  },[user?.id]);
  useEffect(()=>{
    if(!historySelection||loadingChatId!==historySelection||!user?.id)return;
    const owner=user.id,chatId=historySelection,generation=selectionGeneration;
    const timer=setTimeout(()=>{
      if(selectionCurrent(owner,chatId,generation)) {
        setHistoryUnavailable(true);
        setLoadingChatId(null);
      }
    },12000);
    return()=>clearTimeout(timer);
  },[historySelection,loadingChatId,selectionGeneration,user?.id]);
  useEffect(() => {
    if (messages.length === 0) setShowScrollToBottom(false);
  }, [messages.length]);
  const isSending = Boolean(
    (activeChatId && generatingChatIds.has(activeChatId)) ||
    messages.some((m) => streamingMsgIds.has(m.id) || backgroundRunning(m.backgroundStatus,m.backgroundDeadline)),
  );
  useEffect(()=>{
    const jobs=messages.filter(m=>m.backgroundStatus==="running"&&m.backgroundDeadline);
    if(!jobs.length)return;
    const remaining=Math.max(0,Math.min(...jobs.map(m=>Date.parse(m.backgroundDeadline!)))-Date.now());
    const timer=setTimeout(()=>setMessages(prev=>prev.map(m=>m.backgroundStatus==="running"&&!backgroundRunning(m.backgroundStatus,m.backgroundDeadline)?{...m,backgroundStatus:"failed",content:m.content||"⚠ Фоновая генерация не завершилась в отведённое время. Повторите запрос."}:m)),remaining+100);
    return ()=>clearTimeout(timer);
  },[messages]);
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

  const [chats, setChats] = useState<ChatRow[]>([]);
  const [chatHistoryOwner, setChatHistoryOwner] = useState<string>();
  const [welcomeVisit, setWelcomeVisit] = useState(0);
  const welcomeTitles = useMemo(() => {
    if (!user?.id || chatHistoryOwner !== user.id) return [];
    return chats.filter(c => !c.id.startsWith("engine-")).slice(0,40).map(c => c.title);
  }, [chats, chatHistoryOwner, user?.id]);
  const [editChoice, setEditChoice] = useState<{owner:string; chat:string; id:string; draft:string; oldText:string; tail:string[]} | null>(null);
  const [forkBusy,setForkBusy] = useState(false);
  const [forkError,setForkError] = useState("");
  const forkLock = useRef(false);
  const preparedFork = useRef<{ choice: NonNullable<typeof editChoice>; branch: EditBranch } | null>(null);
  const editScope = useRef({owner:user?.id, chat:activeChatId, tab});
  editScope.current = {owner:user?.id, chat:activeChatId, tab};
  useEffect(()=>{setEditChoice(null);setForkError("");},[activeChatId,user?.id,tab]);
  const [assistantIndex, setAssistantIndex] = useState<{ uid: string; threads: AssistantThread[] } | null>(null);
  // Only inspect cached messages while history is visible. No per-chat network reads.
  const [drawerFiles, setDrawerFiles] = useState<ReturnType<typeof historyFiles>>();
  useEffect(() => {
    const owner = user?.id;
    if (!mobileNavOpen || !owner) {
      setDrawerFiles(undefined);
      return;
    }
    const refresh = (event?: Event) => {
      const detail = (event as CustomEvent | undefined)?.detail;
      const collection = detail?.collection || detail?.table;
      if (collection && collection !== "chat_messages") return;
      const rows = owner === GUEST_ID
        ? Object.entries(readGuestStore().messages).flatMap(([chat_id, list]) =>
            list.map((row) => ({ ...row, chat_id, user_id: owner })))
        : Object.values(readLocalCollection("chat_messages"));
      setDrawerFiles(historyFiles(rows, owner));
    };
    refresh();
    window.addEventListener("igseek:local-db-updated", refresh);
    return () => window.removeEventListener("igseek:local-db-updated", refresh);
  }, [mobileNavOpen, user?.id]);
  const activeChatTitle = useMemo(
    () => chats.find((c) => c.id === activeChatId)?.title || "",
    [chats, activeChatId],
  );
  const [chatsLoading, setChatsLoading] = useState(false);
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const savingChatIdRef = useRef<string | null>(null);
  const replayMessagesRef = useRef<((id: string) => void) | null>(null);
  /**
   * Ids of messages that exist in the UI but are not (fully) persisted yet. The cloud/local
   * subscription must never drop them, otherwise the assistant bubble disappears mid-stream and the
   * reply only becomes visible after a page reload.
   */
  const pendingLocalMsgIdsRef = useRef<Set<string>>(new Set());
  // Ephemeral display intent only; never saved in history or sent with messages.
  const chatArrivalTickets = useRef(new Set<string>());
  /** Messages removed by the user (edit-rewind / delete): an aborted stream must not re-save them. */
  const discardedMsgIdsRef = useRef<Set<string>>(new Set());
  const [projects, setProjects] = useState<ProjectRow[]>([]);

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
    const savedTheme = getStoredTheme();
    const savedLang = readStoredLang();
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
    const onNav = (e: CustomEvent) => { if (isWorkspaceTarget(e.detail)) setTab(e.detail); };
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
  }, [setTab]);

  useEffect(() => {
    if (!user) return;
    try {
      const draft = takeWelcomeDraft();
      if (draft && tab === "engine") setEngineDraft(draft);
      else if (draft) setInput((prev) => prev.trim() ? prev + "\n" + draft : draft);
    } catch {}
  }, [user?.id]);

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

  const getSubscriptionAuthToken = async (forceRefresh = false): Promise<string> => {
    if (forceRefresh) {
      accessTokenRef.current = { token: "", fetchedAt: 0 };
      const current = subscriptionFirebaseAuth.currentUser;
      if (!current || current.uid !== user?.id) return "";
      try {
        const token = await current.getIdToken(true);
        if (subscriptionFirebaseAuth.currentUser?.uid !== current.uid) return "";
        accessTokenRef.current = { token, fetchedAt: Date.now() };
        return token;
      } catch { return ""; }
    }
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
      return cached && isJwtFresh(cached) ? cached : "";
    }
  };

  const applySubscriptionState = (next: ClientSubscriptionState, uid?: string | null) => {
    setSubscriptionSnapshot({uid:uid??null,state:next});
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
      setSubscriptionSnapshot({uid:user?.id??null,state:DEFAULT_FREE_SUBSCRIPTION});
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
            token = await getSubscriptionAuthToken(true);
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
    const revalidate = () => { void syncSubscription(true); };
    window.addEventListener("igseek:subscription-refresh", revalidate);
    window.addEventListener("online", revalidate);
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
      window.removeEventListener("igseek:subscription-refresh", revalidate);
      window.removeEventListener("online", revalidate);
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
    const stopRecovery = recoverCloudWrites(uid);

    const unsubLibrary = subscribeCloudLibraryFiles(uid, replaceFlowLibraryFilesFromCloud);
    const unsubChats = subscribeCloudChats(uid, (rows) => {
      if(ownerRef.current!==uid)return;
      setAssistantIndex({ uid, threads: rows.filter(c => c.chat_type === "assistant")
        .map(c => ({ id: c.id, title: c.title, updatedAt: c.updated_at })) });
      const visible = rows.filter((c) => c.chat_type !== "assistant" && !deletedChatIdsRef.current.has(c.id));
      setChatHistoryOwner(uid);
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
      stopRecovery();
      unsubLibrary();
      unsubChats();
      unsubProjects();
      unsubEngineIds();
      unsubMemories();
    };
  }, [user?.id, isGuest]);

  // Direct owner-authenticated recovery is independent of Firestore's reactive
  // client collection, which can return a stale/empty snapshot after reload.
  useEffect(()=>{
    if(!user?.id||isGuest||!activeChatId||user.id.startsWith("local_"))return;
    const owner=user.id,chatId=activeChatId,generation=selectionGeneration;
    return watchBackgroundRecovery(owner,chatId,result=>{
      if(!selectionCurrent(owner,chatId,generation)||subscriptionFirebaseAuth.currentUser?.uid!==owner||discardedMsgIdsRef.current.has(result.meta.id)||deletedChatIdsRef.current.has(chatId))return;
      setMessages(prev=>{
        if(!selectionCurrent(owner,chatId,generation))return prev;
        const current=prev.find(m=>m.id===result.meta.id);
        if(current&&current.backgroundStatus&&current.backgroundStatus!=="running"&&result.status==="running")return prev;
        if(current?.backgroundSaveFailed&&!result.localOnly&&result.status!=="complete")return prev;
        const recovered:ChatMessage={
          ...current,id:result.meta.id,role:"assistant",content:result.content||current?.content||"",
          timestamp:formatMessageTimestamp(result.meta.createdAt),reasoning:result.reasoning??current?.reasoning,
          artifacts:result.artifacts??current?.artifacts,webImages:result.webImages??current?.webImages,
          browserPreview:result.browserPreview??current?.browserPreview,
          images:(result.images as ChatMessage["images"])??current?.images,
          calendarEvents:(result.calendarEvents as ChatMessage["calendarEvents"])??current?.calendarEvents,
          taskEvents:(result.taskEvents as ChatMessage["taskEvents"])??current?.taskEvents,
          gmailEvents:(result.gmailEvents as ChatMessage["gmailEvents"])??current?.gmailEvents,
          refusals:(result.refusals as ChatMessage["refusals"])??current?.refusals,
          tabTransitions:(result.tabTransitions as ChatMessage["tabTransitions"])??current?.tabTransitions,
          memorySaved:result.memorySaved||current?.memorySaved,
          backgroundStatus:result.status,backgroundDeadline:result.deadline,backgroundPosition:result.meta.position,
          backgroundSaveFailed:Boolean(result.localOnly),backgroundLocalSaved:Boolean(result.localOnly),
          stopped:result.status==="cancelled",
        };
        if(current)return prev.map(m=>m.id===current.id?recovered:m);
        const next=[...prev];next.splice(Math.min(result.meta.position,next.length),0,recovered);return next;
      });
    },id=>backgroundJobsRef.current.get(chatId)?.assistantMsg.id===id);
  },[user?.id,activeChatId,isGuest,selectionGeneration]);

  useEffect(() => {
    if (!user || isGuest || user.id === GUEST_ID || user.id.startsWith("local_") || !activeChatId) return;
    const chatId = activeChatId,owner=user.id,generation=selectionGeneration;
    const current=()=>selectionCurrent(owner,chatId,generation)&&subscriptionFirebaseAuth.currentUser?.uid===owner;
    let deferred: {rows:SyncedChatMessageRow[];confirmed:boolean}|undefined;
    const apply = (rows: SyncedChatMessageRow[],confirmed=false) => {
      if(!current()||(!rows.length&&!confirmed))return;
      if(rows.length||confirmed){
        setLoadingChatId(previous=>current()&&previous===chatId?null:previous);
        setHistoryUnavailable(false);
      }
      if (
        savingChatIdRef.current === chatId ||
        backgroundJobsRef.current.has(chatId) ||
        generatingChatIdsRef.current.has(chatId)
      ) {
        deferred = {rows,confirmed};
        return;
      }
      deferred = undefined;
      setMessages((prev) => {
        if(!current())return prev;
        const deleted=getDeletedDocIds("chat_messages");
        if(!rows.length)return prev.filter(m=>!deleted.has(m.id)&&!discardedMsgIdsRef.current.has(m.id));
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

        const mapped = rows.filter(r=>!deleted.has(r.id)&&!discardedMsgIdsRef.current.has(r.id)).map((r) => {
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
            activities: prevMsg?.activities,
            browserPreview: r.background_preview ?? prevMsg?.browserPreview,
            backgroundStatus: prevMsg?.backgroundStatus&&prevMsg.backgroundStatus!=="running"&&(!r.background_status||r.background_status==="running")?prevMsg.backgroundStatus:r.background_status==="running"&&!backgroundRunning(r.background_status,r.background_deadline)?"failed":r.background_status??prevMsg?.backgroundStatus,
            backgroundDeadline: r.background_deadline??prevMsg?.backgroundDeadline,
            backgroundPosition:prevMsg?.backgroundPosition??r.position,
            backgroundSaveFailed:prevMsg?.backgroundSaveFailed&&r.background_status!=="complete",
            backgroundLocalSaved:prevMsg?.backgroundLocalSaved&&r.background_status!=="complete",
            stopped: r.background_status==="cancelled"||prevMsg?.stopped,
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
            !mappedIds.has(m.id) && !deleted.has(m.id) && !discardedMsgIdsRef.current.has(m.id) &&
            (pendingIds.has(m.id) ||
              liveStreamingIds.has(m.id) || Boolean(m.backgroundStatus) ||
              m.images?.some((img) => typeof img.dataUrl === "string" && img.dataUrl.startsWith("data:image/"))),
        );
        // Keep locally-streamed content if the stored copy is still behind (e.g. partial save).
        const reconciled = mapped.map((m) => {
          if (!pendingIds.has(m.id) && !liveStreamingIds.has(m.id)) return m;
          const local = prevById.get(m.id);
          if (!local) return m;
          return (local.content?.length ?? 0) >= (m.content?.length ?? 0) ? { ...m, ...local } : m;
        });
        if(!unsyncedTail.length)return reconciled;
        const combined:ChatMessage[]=[...reconciled];
        for(const m of unsyncedTail){
          if(m.backgroundPosition!==undefined)combined.splice(Math.min(m.backgroundPosition,combined.length),0,m);
          else combined.push(m);
        }
        return combined;
      });
    };
    const replay = (id: string) => { if (id === chatId && deferred) apply(deferred.rows,deferred.confirmed); };
    replayMessagesRef.current = replay;
    const unsub = subscribeCloudChatMessages(user.id, chatId, apply, current);
    return () => {
      if (replayMessagesRef.current === replay) replayMessagesRef.current = null;
      unsub();
    };
  }, [user?.id, activeChatId, isGuest,selectionGeneration]);

  useEffect(() => {
    if (activeChatId && !generatingChatIds.has(activeChatId)) replayMessagesRef.current?.(activeChatId);
  }, [generatingChatIds, activeChatId]);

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
            "display_name, plan, pro_lifetime, proLifetime, subscription_status, subscriptionStatus, subscription_txn_id, subscriptionTxnId, subscription_proof, subscriptionProof, subscription_expires_at, subscriptionExpiresAt, created_at, theme, lang, model, agent, ai_style, ai_creativity, ai_length, new_chat_layout, accent, needs_accent_onboarding, defaults_v2_migrated, prompt_usage, promptUsage";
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
          if (cancelled || inFlightUid !== authUser.id) return;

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
              theme: getStoredTheme(),
              lang: readStoredLang(),
              accent: getStoredAccent(),
              defaults_v2_migrated: true,
              model: "instinct",
              agent: "universal",
            });
          }
          const cachedSubForUser = readCachedSubscription(authUser.id);
          const profileProof = profile?.subscription_proof || profile?.subscriptionProof || null;
          // Never overwrite another device's newer subscription proof with the local cache.
          if (!profileTimedOut && !profileErrored && cachedSubForUser?.proof && !profileProof) {
            void syncSubscriptionProofToProfileFallback(authUser.id, cachedSubForUser, { retries: 2 });
          }
          const resolvedPlan: Plan = cachedSubForUser?.isPro ? "pro" : "free";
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
            let dbLang: LangCode = LANGUAGES.find(l => l.code === profile.lang)?.code ?? readStoredLang();
            if (!profile.defaults_v2_migrated) {
              dbTheme = profile.theme === "light" ? "light" : getStoredTheme();
              void supabase
                .from("profiles")
                .update({ theme: dbTheme, lang: dbLang, defaults_v2_migrated: true, updated_at: new Date().toISOString() })
                .eq("id", authUser.id);
            }
            const dbModel = profile.model as ModelId;
            const dbAgent = profile.agent as AgentId;
            readChatLayout(authUser.id, profile.new_chat_layout);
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
            const dbAccent = (profile.accent as AccentId | undefined) ?? getStoredAccent();
            if (dbAccent === "custom" || ACCENT_PRESETS.some((p) => p.id === dbAccent)) {
              setAccent(dbAccent);
              applyAccent(dbAccent, dbTheme);
            }
            syncPromptUsageFromCloud(authUser.id, profile.prompt_usage || profile.promptUsage);
          }
          setPrefsHydrated(true);
          // Firebase accounts already have live, owner-scoped listeners.
          if (subscriptionFirebaseAuth.currentUser?.uid === authUser.id) return;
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
        inFlightUid = null;
        inFlightPromise = null;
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
        restoredChatOwner.current=null;
        writeActiveChatSession(window.sessionStorage,"",null);
        setActiveChatIdState(null);
        activeChatIdRef.current=null;
        selectionRef.current={ownerId:null,chatId:null,generation:selectionRef.current.generation+1};
        setSelectionGeneration(selectionRef.current.generation);
        setHistorySelection(null);
        setLoadingChatId(null);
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
      setChatHistoryOwner(id);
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
    if(ownerRef.current!==id)return;
    const rows = ((data ?? []) as Array<ChatRow & { chat_type?: string }>).filter(
      (c) => c.chat_type !== "assistant" && !deletedChatIdsRef.current.has(c.id),
    );
    setChatHistoryOwner(id);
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
    try {
      const { error } = await supabase.from("chats").update({ is_saved: next }).eq("id", chatId);
      if (error) throw error;
    } catch {
      setChats((prev) => prev.map((c) =>
        c.id === chatId && c.is_saved === next ? { ...c, is_saved: !next } : c,
      ));
      toast.error(t("Failed to save changes"));
    }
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
  const latestPrefs = useRef({ theme, accent, lang, model, agent });
  latestPrefs.current = { theme, accent, lang, model, agent };
  useEffect(() => {
    if (!prefsHydrated || !user || isGuest || user.id.startsWith("local_")) return;
    const uid = user.id;
    return subscribeCloudProfile(uid, prefs => {
      readChatLayout(uid, prefs.new_chat_layout);
      const current = latestPrefs.current;
      // Do not race a local change still waiting for the debounce below.
      const signature = (p: typeof current) => [uid, p.theme, p.accent, p.lang, p.model, p.agent].join("|");
      if (syncedPrefsSignatureRef.current && syncedPrefsSignatureRef.current !== signature(current)) return;
      const next = { ...current };
      if (prefs.theme === "light" || prefs.theme === "dark") next.theme = prefs.theme;
      if (prefs.accent === "custom" || ACCENT_PRESETS.some(p => p.id === prefs.accent)) next.accent = prefs.accent;
      if (LANGUAGES.some(l => l.code === prefs.lang)) next.lang = prefs.lang;
      if (MODELS.some(m => m.id === prefs.model)) next.model = prefs.model;
      if (AGENTS.some(a => a.id === prefs.agent)) next.agent = prefs.agent;
      syncedPrefsSignatureRef.current = signature(next);
      if (next.theme !== current.theme) setTheme(next.theme);
      if (next.accent !== current.accent) setAccent(next.accent);
      setLang(next.lang);
      setModel(next.model);
      setAgent(next.agent);
      if (prefs.display_name) setUser(prev => prev?.id === uid ? { ...prev, name: prefs.display_name } : prev);
      try {
        for (const key of ["ai_style", "ai_length", "ai_creativity"]) {
          if (typeof prefs[key] === "string") window.localStorage.setItem("igseek:" + key, prefs[key]);
        }
      } catch {}
    }, () => window.dispatchEvent(new Event("igseek:subscription-refresh")));
  }, [user?.id, prefsHydrated, isGuest, readChatLayout]);
  useEffect(() => {
    if (!user || !prefsHydrated || isGuest) {
      syncedPrefsSignatureRef.current = null;
      return;
    }
    const uid = user.id;
    const signature = `${uid}|${theme}|${accent}|${lang}|${model}|${agent}`;
    if (!syncedPrefsSignatureRef.current?.startsWith(uid + "|")) {
      // Seed signature right after hydration so initial load does not burn a Firestore write
      syncedPrefsSignatureRef.current = signature;
      return;
    }
    if (syncedPrefsSignatureRef.current === signature) return;
    const handle = setTimeout(() => {
      syncedPrefsSignatureRef.current = signature;
      void supabase
        .from("profiles")
        .update({ theme, accent, lang, model, agent, updated_at: new Date().toISOString() })
        .eq("id", uid);
    }, 400);
    return () => clearTimeout(handle);
  }, [user?.id, prefsHydrated, isGuest, theme, accent, lang, model, agent]);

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
    const ownerId = user.id;
    setUser((previous) => previous?.id === ownerId ? { ...previous, ...patch } : previous);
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
  useEffect(() => {
    if (tab !== "wave") {
      waveDictationDraftRef.current = null;
      return;
    }
    const originalDraft = waveDictationDraftRef.current;
    if (originalDraft === null || chatVoice.isRecording || chatVoice.isTranscribing) return;
    waveDictationDraftRef.current = null;
    if (input.trim() && input.trim() !== originalDraft.trim()) {
      setTab("chat");
      toast.success(lang === "ru" ? "Голосовой запрос добавлен в чат" : "Voice message added to Chat");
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
    deferredLibraryFile?: File; // Unsynced CSV until the user actually sends it.
  };
  const [attachments, setAttachments] = useState<ChatAttachmentItem[]>([]);
  const [composerLongTextOpen, setComposerLongTextOpen] = useState(false);
  const removeAttachment = (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id));

  const chatToolScope=JSON.stringify([user?.id,isGuest,tab,activeChatId,welcomeVisit,selectionGeneration,displayPlan]);
  const [chatTool,setChatTool]=useState<{scope:string;tool:LocalFeature;request:string}|null>(null);
  const localChatTool=tab==="chat" && chatTool?.scope===chatToolScope ? chatTool : null;
  useEffect(()=>{setChatTool(cur=>cur?.scope===chatToolScope?cur:null);},[chatToolScope]);
  const openChatTool=(tool:LocalFeature, request="")=>{
    if(tab!=="chat" || isSending || isLocked || !requireTool(tool))return;
    if(attachments.length) {
      if(tool==="canon"){toast.info(lang==="ru"?"Сначала удалите вложения. Источники выбираются внутри Canon.":"Remove attachments first. Sources are selected in Canon.");return;}
      setAttachments([]);
      toast.info(lang==="ru"?"Вложения убраны из сообщения. Для Twin выберите CSV заново внутри инструмента. Ранее загруженные в библиотеку файлы останутся там.":"Attachments removed from this message. Choose your CSV again inside Twin. Previously uploaded library files remain there.");
    }
    dismissChatKeyboard(composerRef.current);
    setInput("");setChatTool({tool,scope:chatToolScope, request:tool==="canon"?request.slice(0,600):""});
  };

  const formatFileSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const attachFiles = async (files: File[]) => {
    if (!files.length || localChatTool || document.querySelector('[data-igseek-local-tool="twin"]')) return;
    if (!isAuthed) { setAuthOpen(true); return; }
    if (isLocked) { setProfileOpen(true); return; }
    const MAX = 200 * 1024 * 1024;
    const IMG_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "heic", "heif", "ico"]);
    for (const file of files.slice(0, 8)) {
      if (file.size > MAX) {
        toast.error(t("File is too large") + " (max 200MB)");
        continue;
      }
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      // CSV selection is not upload consent: the next action may be a private Twin.
      // All other types keep their existing behavior; ordinary CSV sends still save a library copy.
      const deferCsv=ext==="csv" || ext==="tsv" || /^(?:text\/(?:csv|tab-separated-values)|application\/csv)(?:;|$)/i.test(file.type);
      if(!deferCsv) void addFileToUnifiedLibrary(file, { taskTitle: file.name }).catch(() => {});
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
                ...(deferCsv?{deferredLibraryFile:file}:{}),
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

  // A single frame loop chases the changing end of the visible chat. Do not
  // restart native smooth scrolling per token or queue an animation behind IME frames.
  const chatMotionFrame = useRef(0);
  const liveChat = useRef(false);
  useLayoutEffect(() => { liveChat.current = isSending; }, [isSending]);
  const stopChatTail = useCallback(() => {
    cancelAnimationFrame(chatMotionFrame.current);
    chatMotionFrame.current = 0;
  }, []);
  const followChatTail = useCallback((animate = false) => {
    const port = scrollContainerRef.current;
    if (!port || tab !== "chat") return;
    if (!stickToBottomRef.current) {
      // The reader can move 10px from the end, then stay still as a large
      // chunk arrives. No scroll event fires when content grows below them.
      setShowScrollToBottom(port.scrollHeight - port.clientHeight - port.scrollTop > 48);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!animate || reduce.matches || document.hidden) {
      stopChatTail();
      port.scrollTop = port.scrollHeight;
      lastChatScrollTop.current = port.scrollTop;
      return;
    }
    if (chatMotionFrame.current) return;
    let previous = 0;
    const step = (now: number) => {
      chatMotionFrame.current = 0;
      if (!stickToBottomRef.current || !port.isConnected) return;
      const end = Math.max(0, port.scrollHeight - port.clientHeight);
      const gap = end - port.scrollTop;
      const dt = previous ? Math.max(1, now - previous) : 16;
      previous = now;
      // Time-based, not frame-rate-based; at least one CSS pixel converges
      // on devices with quantized scroll offsets.
      const advance = Math.max(1, gap * (1 - Math.exp(-dt / 52)));
      port.scrollTop = gap <= 1 || reduce.matches || document.hidden ? end :
        Math.min(end, port.scrollTop + advance);
      lastChatScrollTop.current = port.scrollTop;
      if (end - port.scrollTop > 1) chatMotionFrame.current = requestAnimationFrame(step);
    };
    chatMotionFrame.current = requestAnimationFrame(step);
  }, [tab, stopChatTail]);
  useLayoutEffect(() => {
    stickToBottomRef.current = true;
    lastChatScrollTop.current = 0;
    return stopChatTail;
  }, [tab, activeChatId, stopChatTail]);
  useLayoutEffect(() => {
    if (!chatFeed || tab !== "chat") return;
    followChatTail();
    const port = scrollContainerRef.current;
    if (!port || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      // A keyboard resize follows native geometry directly; a growing live
      // answer follows smoothly. A settled/restored conversation never animates.
      const portChanged = entries.some(entry => entry.target === port);
      followChatTail(!portChanged && (liveChat.current || chatMotionFrame.current !== 0));
    });
    observer.observe(port);
    observer.observe(chatFeed);
    return () => { observer.disconnect(); stopChatTail(); };
  }, [tab, chatFeed, activeChatId, followChatTail, stopChatTail]);
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") followChatTail(liveChat.current);
  }, [messages, followChatTail]);

  const stopStreaming = () => {
    // A background chat keeps its own stream, cancellation token and receipt.
    const key = activeChatId ?? "__pending__";
    const job = backgroundJobsRef.current.get(key);
    if (!job) {
      const restored = messages.find(m=>backgroundRunning(m.backgroundStatus,m.backgroundDeadline));
      if(restored&&user?.id) void cancelBackgroundChat(user.id,restored.id).then(ok=>{
        if(ok)setMessages(prev=>prev.map(m=>m.id===restored.id?{...m,backgroundStatus:"cancelled",stopped:true}:m));
        else toast.error(t("Could not stop the background generation. Refresh and retry."));
      });
    }
    if (job) {
      if (isWithinCancelRefundWindow(job.receipt) && refundPrompt(job.receipt)) {
        toast.info(t("Request cancelled within 5s — prompt refunded."));
      }
      if (activeChatReceiptRef.current === job.receipt) activeChatReceiptRef.current = null;
      const id = job.assistantMsg.id;
      if(job.backgroundDispatched&&job.backgroundOwner)void cancelBackgroundChat(job.backgroundOwner,id).then(ok=>{if(ok)setMessages(prev=>prev.map(m=>m.id===id?{...m,backgroundStatus:"cancelled"}:m));});
      job.controller.abort();
      backgroundJobsRef.current.delete(key);
      setMessages((prev) =>
        prev.map((m) => m.id === id
          ? { ...m, pendingImage: undefined, stopped: true, activities: settleActivities(m.activities, true) }
          : m),
      );
      setStreamingMsgIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setGeneratingChatIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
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
    setWelcomeVisit(n => n + 1);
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

  const loadChat = async (chatId: string,force=false) => {
    if (!user||deletedChatIdsRef.current.has(chatId)) return;
    if (!force&&chatId===activeChatIdRef.current&&selectionRef.current.ownerId===user.id&&messages.length>0&&tab==="chat")return;
    setActiveChatId(chatId,true);
    setAttachments([]);
    setTab("chat");

    const activeJob = backgroundJobsRef.current.get(chatId);
    if (activeJob && activeJob.ownerId===user.id) {
      setLoadingChatId(null);
      setMessages([...activeJob.baseMessages, activeJob.assistantMsg]);
      setTab("chat");
      return;
    }

    setMessages([]);
    if (isGuest) {
      setLoadingChatId(null);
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
    // Immediately restore only the selected account/conversation. The live
    // listener will reconcile it with cloud; a slow request must not blank it.
    const rows=readCachedChatMessages(user.id,chatId);
    if(rows.length||user.id.startsWith("local_"))setLoadingChatId(null);
    if (rows.length > 0) {
      setMessages(
        rows.map((r: any) => ({
          id: r.id,
          role: r.role as "user" | "assistant",
          content: r.content ?? "",
          timestamp: formatMessageTimestamp(r.created_at || r.createdAt),
          reasoning: r.reasoning ?? undefined,
          artifacts: (r.artifacts as Artifact[] | null) ?? undefined,
          images: (r.images as GeneratedImage[] | null) ?? undefined,
          webImages: (r.web_images ?? r.webImages ?? undefined) as WebImagePayload[] | undefined,
          calendarEvents: (r.calendar_events ?? r.calendarEvents ?? undefined) as CalendarEventPayload[] | undefined,
          taskEvents: (r.task_events ?? r.taskEvents ?? undefined) as ChatMessage["taskEvents"] | undefined,
          gmailEvents: (r.gmail_events ?? r.gmailEvents ?? undefined) as ChatMessage["gmailEvents"] | undefined,
          refusals: (r.refusals as ChatMessage["refusals"] | null) ?? undefined,
          tabTransitions: (r.tab_transitions ?? r.tabTransitions ?? undefined) as ChatMessage["tabTransitions"] | undefined,
          memorySaved: Boolean(r.memory_saved ?? r.memorySaved) || undefined,
          browserPreview:r.background_preview,
          backgroundStatus: backgroundStatus(r.background_status),
          backgroundDeadline: r.background_deadline,
          backgroundPosition:r.position,
          variants: Array.isArray(r.variants) ? (r.variants as ChatMessageVariant[]) : undefined,
          activeVariantIndex: typeof (r.active_variant_index ?? r.activeVariantIndex) === "number" ? (r.active_variant_index ?? r.activeVariantIndex) : undefined,
        })),
      );
    }
    setTab("chat");
  };

  // Restore after the authenticated owner is known, never from another user's
  // session or after the user has already opened/created a different chat.
  useEffect(() => {
    const owner=user?.id;
    if(!authReady||!owner||tab!=="chat"||restoredChatOwner.current===owner)return;
    restoredChatOwner.current=owner;
    const saved=readActiveChatSession(window.sessionStorage,owner);
    if(saved&&!activeChatIdRef.current&&!deletedChatIdsRef.current.has(saved))void loadChat(saved);
  },[authReady,user?.id,tab]);

  const deleteChat = async (chatId: string) => {
    if (!user) return;
    deletedChatIdsRef.current.add(chatId);

    const activeJob = backgroundJobsRef.current.get(chatId);
    if (activeJob) {
      if(activeJob.backgroundDispatched&&activeJob.backgroundOwner)void cancelBackgroundChat(activeJob.backgroundOwner,activeJob.assistantMsg.id);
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
    forgetBackgroundJob(user.id,{chatId});
    forgetGuided(user.id,"chat",chatId);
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
      ownerId:user?.id,
    });
    if (chatId) {
      setGeneratingChatIds((prev) => new Set(prev).add(chatId));
    }

    let durableBackground = false,backgroundDispatched=false,validatedGuidedRoot=false;
    let rafFlushId: number | null = null;
    let flushedFirstToken = false;
    const flushLiveUiNow = () => {
      if (rafFlushId !== null) {
        cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      const job = backgroundJobsRef.current.get(jobKey);
      if (job && job.controller !== controller) return;
      if (job) job.assistantMsg = { ...currentAssistantMsg };
      if (activeChatIdRef.current === chatId && ownerRef.current===user?.id) {
        setMessages((prev) => {
          if(activeChatIdRef.current!==chatId||ownerRef.current!==user?.id)return prev;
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
      if (job && job.controller !== controller) return;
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
      const currentPrompt=baseMessages.findLast(m=>m.role==="user")?.content??"";
      if(originSelected){
        if(!user||!isCurrentCreatorOwner(user.id))throw Error(lang==="ru"?"Войдите в аккаунт разработчика.":"Sign in to your developer account.");
        if(sentAttachments.length)throw Error(lang==="ru"?"Origin пока поддерживает только текст.":"Origin currently supports text only.");
        if(origin9MilanSelected&&!origin9MilanAvailable)throw Error(lang==="ru"?"Origin 9B V5 недоступна. Выберите другую модель явно.":"Origin 9B V5 is unavailable. Select another model explicitly.");
        if(origin14Selected&&!origin14Available)throw Error(lang==="ru"?"Origin 14B недоступна.":"Origin 14B unavailable.");
        try{
          const answer=origin9MilanSelected?await origin9MilanReply(user.id,baseMessages,controller.signal):origin14Selected?await origin14Reply(user.id,baseMessages,controller.signal):
            await creatorRequest(user.id,"/api/chat?purpose=origin-lab",{method:"POST",body:{action:"chat",messages:originHistory(baseMessages)},signal:controller.signal}) as {ok?:boolean;model?:string;text?:string;truncated?:boolean};
          if(controller.signal.aborted||ownerRef.current!==user.id||discardedMsgIdsRef.current.has(assistantMsg.id)||backgroundJobsRef.current.get(jobKey)?.controller!==controller)return;
          if(!answer.ok||answer.model!==(origin9MilanSelected?ORIGIN9_MILAN_MODEL_ID:origin14Selected?ORIGIN14_MODEL_ID:ORIGIN_MODEL_ID)||!answer.text?.trim())throw Error(lang==="ru"?"Origin не вернула подтверждённый ответ.":"Origin did not return a verified response.");
          const badge=originToolPreviewSelected&&"toolReceipt" in answer?verifiedOriginToolBadge(answer.toolReceipt):null;
          if(badge)currentAssistantMsg.activities=[{id:1,tool:badge.name,state:badge.ok?"complete":"failed"}];
          currentAssistantMsg.content=answer.text+(originToolPreviewSelected&&answer.truncated?(lang==="ru"?"\n\n*Ответ ограничен лимитом модели.*":"\n\n*Response reached the model output limit.*"):"");updateLiveUi(true);return;
        }catch(e){if(e instanceof CreatorRequestError){if(e.status===401||e.status===403){if(origin9MilanSelected)setOrigin9MilanAccess(null);else if(origin14Selected)setOrigin14Access(null);else{setOriginAccess(null);setOriginAccount(null);}}if(e.code==="origin_tool_invalid_arguments")throw Error(lang==="ru"?"Проверьте аргументы команды Origin в меню инструментов.":"Check the Origin tool arguments in the tool menu.");
          if(e.code==="origin_context_exceeded")throw Error(lang==="ru"?"Этот запрос целиком не помещается в контекст Origin. Уточните вопрос или начните новый диалог.":"This full request exceeds Origin’s context. Narrow the request or start a new conversation.");
          if(e.code==="origin_tool_source_unavailable")throw Error(lang==="ru"?"Источник данных временно недоступен. Origin не получила результат.":"The data source is unavailable. Origin did not receive a result.");
          throw Error(lang==="ru"?`Origin: ${e.status===429?"модель занята":"не удалось получить ответ"} (${e.code})`:`Origin: ${e.code}`);}throw e;}
      }
      if(!sentAttachments.length && isGuidedRequest(currentPrompt)){
        // Enforce the capture, including regenerated turns. A root is never a generic tool or background job.
        const captured={...castContext,scopeId:chatId};
        if(!chatId || (guidedGoal(currentPrompt)&&!captured.ownerId))throw Error(lang==="ru"?"Войдите в аккаунт.":"Sign in to continue.");
        const {step,artifact,text}=await requestGuidedRoot(captured,currentPrompt,controller.signal,lang!=="ru");
        if(controller.signal.aborted || ownerRef.current!==user?.id || discardedMsgIdsRef.current.has(assistantMsg.id) ||
            deletedChatIdsRef.current.has(chatId) || backgroundJobsRef.current.get(jobKey)?.controller!==controller)return;
        currentAssistantMsg.content=text;
        if(step&&artifact&&await registerGuidedRoot(guidedSlot(captured,assistantMsg.id,artifact.id),step)){
          if(controller.signal.aborted || ownerRef.current!==user?.id || discardedMsgIdsRef.current.has(assistantMsg.id) ||
            deletedChatIdsRef.current.has(chatId) || backgroundJobsRef.current.get(jobKey)?.controller!==controller)return;
          validatedGuidedRoot=true;
          currentAssistantMsg.artifacts=[artifact];
          currentAssistantMsg.content ||= lang==="ru"?"Развилка готова. Откройте вариант ниже.":"Your fork is ready. Try a path below.";
        }
        updateLiveUi(true);return;
      }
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
      const filteredHistory = recentTurns(baseMessages.filter(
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
      ));
      const castPrompt = filteredHistory.findLast(m => m.role === "user")?.content || "";
      const explicitCast = !sentAttachments.length && !webSearch && !(councilMode && subscriptionState.isPro) &&
        !(displayPlan!=="free" && researchEnabled()) && isCastText(castPrompt, CAST_LIMITS.topic) && castIntent(castPrompt) === "explicit";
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
      if (!explicitCast && wantsFullLibraryPayload) {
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
      // An explicit Cast setup requires no older chat, personal memory,
      // library, image, connector, or custom instruction data. Roles only
      // receive the discussion the user later reviews inside the Cast card.
      const requestPayload = JSON.stringify(explicitCast ? {
        messages:[{role:"user",content:castPrompt}],
        workspace:"chat", model, agent:"universal",
        reasoningEffort:subscriptionState.isPro?effort:"low",
        ...(subscriptionState.isUltra&&ultraModel?{ultraModel}:{}),
        ...(deviceFp?{deviceFp}:{}),
      } : {
        messages: payloadMessages,
        workspace: "chat",
        // Legacy field name: background chat uses this for dialog ownership, not browser access.
        ...(chatId && user && !isGuest && !user.id.startsWith("local_") ? {browserChatId:chatId}:{}),
        reasoning: thinking && subscriptionState.isPro,
        councilMode: councilMode && subscriptionState.isPro,
        webSearch,
        model,
        agent: !subscriptionState.isPro && (agent === "coder" || agent === "hacker" || agent === "creative") ? "universal" : agent,
        ...freedomReplyProfile(freedomSelected),
        aiStyle: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_style") || "") : "",
        aiCreativity: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_creativity") || "balance") : "balance",
        aiLength: subscriptionState.isPro ? (window.localStorage.getItem("igseek:ai_length") || "medium") : "medium",
        gmailConnected: !!getCachedGmailToken() && isPluginInstalled("google_gmail"),
        customSkillPrompt: buildCustomSkillsPromptForMessage(payloadMessages[payloadMessages.length - 1]?.content || "") || undefined,
        clientTimeIso: nowClient.toISOString(),
        clientLocalTime: nowClient.toLocaleString(localeFor(lang), {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
        reasoningEffort: subscriptionState.isPro ? effort : "low",
        ...(subscriptionState.isUltra && ultraModel ? { ultraModel } : {}),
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
      const lastPrompt=payloadMessages.filter(m=>m.role==="user").at(-1)?.content||"";
      // Binary generation and local workspace-file transfer have their own
      // foreground handlers. Never lose a large binary on a background write.
      const compoundTurn=Boolean(compoundToolIntent(lastPrompt));
      const deepResearch=displayPlan!=="free"&&researchEnabled()&&!compoundTurn;
      const canBackground=Boolean(!compoundTurn&&!explicitCast&&!deepResearch&&chatId&&user&&!isGuest&&!user.id.startsWith("local_")&&accessToken&&!regenMeta&&
        !sentAttachments.length&&!/\b(?:video|zip|download|image)\b|(?:видео|архив|скачай|картинк|фотограф|изображени)/i.test(lastPrompt));
      const runStreamAttempt = async () => {
        if(canBackground&&preSavePromise)await preSavePromise;
        const init:RequestInit = {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
            ...(deviceFp ? { "x-device-fp": deviceFp } : {}),
          },
          body: requestPayload,
          signal: controller.signal,
        };
        const res=explicitCast ? await fetch("/api/chat",init)
          : deepResearch ? await startDeepResearch(init,lastPrompt,lang==="ru",JSON.stringify([user?.id??null,chatId]))
          : await chatWithGitHub(init, {workspace:"chat",...(canBackground&&chatId&&user?{backgroundJob:{owner:user.id,id:assistantMsg.id,chatId,position:assistantPosition,createdAt:new Date().toISOString(),onDispatch:()=>{backgroundDispatched=true;const j=backgroundJobsRef.current.get(jobKey);if(j?.controller===controller){j.backgroundDispatched=true;j.backgroundOwner=user.id;}},onRejected:()=>{backgroundDispatched=false;const j=backgroundJobsRef.current.get(jobKey);if(j?.controller===controller)j.backgroundDispatched=false;}}}:{})});
        durableBackground=res.headers.get("x-igseek-background")==="1";
        if(durableBackground){
          currentAssistantMsg.backgroundStatus="running";
          currentAssistantMsg.backgroundPosition=assistantPosition;
          currentAssistantMsg.backgroundDeadline=new Date(Date.now()+240_000).toISOString();
          updateLiveUi(true);
        }else if(res.headers.get("x-igseek-background-unavailable")==="1")toast.warning(t("Background storage unavailable. Keep this page open until the reply finishes."));

        if (!res.ok) throw await readApiError(res);
        if (!res.body) {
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

      // Mutating chat requests are never silently replayed.
      const streamBody = await runStreamAttempt();

      const reader = streamBody.getReader();
      const sse = new SseDecoder();
      const receiveWorkspaceFile = createWorkspaceFileReceiver(user?.id);
      let receivedDone = false;
      let partialWarning = false;
      let contentBuf = "";
      let reasoningBuf = "";

      let streamDone = false;
      while (!streamDone) {
        const { done, value } = await reader.read();
        streamDone = done;
        for (const {event:currentEvent,data:raw} of sse.push(value,done)) {
          {
            {
              if(currentEvent==="background_save_failed"){
                currentAssistantMsg.backgroundSaveFailed=true;
                updateLiveUi(true);continue;
              }
              if(currentEvent==="done"){receivedDone=true;continue;}
              if(currentEvent==="stream_warning"){partialWarning=true;continue;}
              if (currentEvent === "tool_activity") {
                currentAssistantMsg.activities = applyActivityFrame(currentAssistantMsg.activities, raw);
                updateLiveUi(true);
                continue;
              }
              if (currentEvent === "browser_preview") {
                const frame=readBrowserPreview(raw);
                if(frame){currentAssistantMsg.browserPreview=frame;updateLiveUi(true);}
              } else if (currentEvent === "delta") {
                try {
                  contentBuf += readTextDelta(raw);
                  currentAssistantMsg.content = contentBuf;
                  if (reasoningBuf) currentAssistantMsg.reasoning = reasoningBuf;
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "reasoning") {
                try {
                  reasoningBuf += readTextDelta(raw);
                  currentAssistantMsg.reasoning = reasoningBuf;
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === WORKSPACE_FILE_EVENT) {
                if (!controller.signal.aborted) {
                  const art = receiveWorkspaceFile(raw);
                  if (art) {
                    currentAssistantMsg.artifacts = [...(currentAssistantMsg.artifacts ?? []), art];
                    updateLiveUi(true);
                  }
                }
              } else if (currentEvent === ZIP_FRAME_EVENT) {
                if (!controller.signal.aborted && !currentAssistantMsg.artifacts?.some(a => a.kind === "workspace_zip")) {
                  const art = readWorkspaceZipFrame(raw, user?.id);
                  if (art) {
                    currentAssistantMsg.artifacts = [...(currentAssistantMsg.artifacts ?? []), art];
                    updateLiveUi(true);
                  }
                }
              } else if (currentEvent === "artifact") {
                try {
                  const art = readArtifactFrame(raw);
                  if (!art) continue; // ZIP is accepted only from its dedicated validated event.
                  currentAssistantMsg.artifacts = [...(currentAssistantMsg.artifacts ?? []), art];
                  updateLiveUi();
                  // Native inline artifacts already belong to this conversation.
                  // Avoid duplicating documents and private evidence in the shared Library.
                  if (isInteractiveFeatureLanguage(art.language)) continue;
                  // Persist immediately so chat artifacts are available in Library even
                  // if the user navigates away before the background sync finishes.
                  const extMapForLibrary: Record<string, string> = {
                    html: "html", css: "css", javascript: "js", js: "js",
                    typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
                    python: "py", py: "py", json: "json", yaml: "yml",
                    yml: "yml", markdown: "md", md: "md", sql: "sql",
                    bash: "sh", sh: "sh", text: "txt", txt: "txt", "vector-animation": "json",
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
                    : photoPolicyCopy[lang].fallback;
                  currentAssistantMsg.imageFallbackNotice = noticeText;
                  toast.info(noticeText, { duration: 6000 });
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "photo_usage") {
                try {
                  const quota = JSON.parse(raw) as { used?: number; limit?: number; resetAt?: number };
                  applyServerPhotoUsage(usageUid, quota);
                } catch {  }
              } else if (currentEvent === "image_limit") {
                try {
                  const limitEvt = JSON.parse(raw) as {
                    used?: number;
                    limit?: number;
                    resetAt?: number;
                  };
                  const effectiveReset = applyServerPhotoUsage(usageUid, limitEvt);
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
                    summary: rawEvt?.summary || (rawEvt?.action === "update" ? "" : "Calendar Event"),
                    description: rawEvt?.description,
                    location: rawEvt?.location,
                    start: rawEvt?.start?.dateTime || rawEvt?.start?.date ? rawEvt.start : rawEvt?.action === "update" && !rawEvt?.startTime ? {} : { dateTime: safeStart },
                    end: rawEvt?.end?.dateTime || rawEvt?.end?.date ? rawEvt.end : rawEvt?.action === "update" && !rawEvt?.endTime ? {} : { dateTime: safeEnd },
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
              } else if (currentEvent === "notification_event" || currentEvent === "notification") {
                const notifEvt = handleNotificationFrame(currentEvent, raw);
                if (notifEvt) {
                  currentAssistantMsg.notifications = [...(currentAssistantMsg.notifications ?? []), notifEvt];
                  updateLiveUi();
                }
              } else if (currentEvent === "refusal_event") {
                try {
                  const refEvt = JSON.parse(raw);
                  currentAssistantMsg.refusals = [...(currentAssistantMsg.refusals ?? []), refEvt];
                  updateLiveUi();
                } catch {  }
              } else if (currentEvent === "tab_transition_event") {
                try {
                  const card = readTabRecommendation(JSON.parse(raw), "chat");
                  if (card && !currentAssistantMsg.tabTransitions?.length) {
                    currentAssistantMsg.tabTransitions = [card]; updateLiveUi();
                  }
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
                partialWarning = true;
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
      if (!controller.signal.aborted && (partialWarning || !receivedDone) && (contentBuf.trim() || currentAssistantMsg.artifacts?.length || currentAssistantMsg.webImages?.length || currentAssistantMsg.images?.length)) toast.warning(t("Response interrupted. Partial result preserved."));
      if (
        !controller.signal.aborted &&
        !contentBuf.trim() &&
        !currentAssistantMsg.limitCooldown &&
        !currentAssistantMsg.artifacts?.length &&
        !currentAssistantMsg.images?.length &&
        !currentAssistantMsg.webImages?.length &&
        !currentAssistantMsg.calendarEvents?.length &&
        !currentAssistantMsg.taskEvents?.length &&
        !currentAssistantMsg.gmailEvents?.length &&
        !currentAssistantMsg.refusals?.length &&
        !currentAssistantMsg.tabTransitions?.length && !currentAssistantMsg.browserPreview
      ) {
        currentAssistantMsg.content = "⚠️ " + t("Failed to get a response from the server. Please try again.");
      }
      currentAssistantMsg.pendingImage = undefined;
      if(durableBackground)currentAssistantMsg.backgroundStatus=receivedDone&&!partialWarning?"complete":"failed";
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
        if (hasExistingResult) toast.warning(t("Response interrupted. Partial result preserved."));
        if (!hasExistingResult) {
          const cleanErr = apiErrorMessage(err, t);
          const errorDetail = cleanErr ? ` — ${cleanErr}` : "";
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
      const settled = settleActivities(currentAssistantMsg.activities, controller.signal.aborted);
      if (settled !== currentAssistantMsg.activities) {
        currentAssistantMsg.activities = settled;
        if (!controller.signal.aborted) updateLiveUi(true);
      }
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
        if(currentAssistantMsg.backgroundSaveFailed&&user?.id&&hasGeneratedOutput&&!discardedMsgIdsRef.current.has(assistantMsg.id)&&!deletedChatIdsRef.current.has(chatId)){
          const frame=currentAssistantMsg.browserPreview;
          currentAssistantMsg.backgroundLocalSaved=saveBackgroundLocalResult({owner:user.id,id:assistantMsg.id,chatId,position:assistantPosition,createdAt:new Date().toISOString()},
            {content:currentAssistantMsg.content,reasoning:currentAssistantMsg.reasoning,artifacts:currentAssistantMsg.artifacts,images:currentAssistantMsg.images,
              web_images:currentAssistantMsg.webImages,calendar_events:currentAssistantMsg.calendarEvents,task_events:currentAssistantMsg.taskEvents,gmail_events:currentAssistantMsg.gmailEvents,
              refusals:currentAssistantMsg.refusals,tab_transitions:currentAssistantMsg.tabTransitions,memory_saved:currentAssistantMsg.memorySaved,
              background_preview:frame?{...frame,url:frame.origin}:undefined},currentAssistantMsg.backgroundStatus||"failed",currentAssistantMsg.backgroundDeadline);
          updateLiveUi(true);
        }
        if (ownsJobSlot || !backgroundJobsRef.current.has(chatId)) {
          setGeneratingChatIds((prev) => {
            const next = new Set(prev);
            next.delete(chatId);
            return next;
          });
        }

        const asst = currentAssistantMsg;
        if(durableBackground||backgroundDispatched){
          if(savingChatIdRef.current===chatId)savingChatIdRef.current=null;
          pendingLocalMsgIdsRef.current.delete(asst.id);
          if(chatEnsureMeta?.userMsg)pendingLocalMsgIdsRef.current.delete(chatEnsureMeta.userMsg.id);
          replayMessagesRef.current?.(chatId);
        }
        if (!durableBackground && !backgroundDispatched && user && !deletedChatIdsRef.current.has(chatId) && !discardedMsgIdsRef.current.has(asst.id)) {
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
                const sameReply = () =>
                  (user.id.startsWith("local_") || subscriptionFirebaseAuth.currentUser?.uid === user.id) &&
                  ownerRef.current===user.id && !deletedChatIdsRef.current.has(chatId) &&
                  !discardedMsgIdsRef.current.has(asst.id) && !getDeletedDocIds("chats").has(chatId) &&
                  !getDeletedDocIds("chat_messages").has(asst.id);
                const insertReply = () => supabase.from("chat_messages").insert({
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
                if(!sameReply()) return;
                // Firebase adapter records the exact reply in the local cache and
                // owner-scoped durable outbox synchronously, before waiting for
                // its network acknowledgement. Header and prompt were queued
                // at send time. Immediate reload cannot lose the root.
                const earlyReply=validatedGuidedRoot ? insertReply() : null;
                if (preSavePromise) {
                  await preSavePromise.catch(() => {});
                }
                if (!sameReply()) return;
                if (chatEnsureMeta?.title) {
                  await supabase.from("chats").insert({
                    id: chatId,
                    user_id: user.id,
                    title: chatEnsureMeta.title,
                    chat_type: "chat",
                    updated_at: nowIso,
                  });
                }
                if (chatEnsureMeta?.userMsg && sameReply() && !getDeletedDocIds("chat_messages").has(chatEnsureMeta.userMsg.id)) {
                  await supabase.from("chat_messages").insert({
                    id: chatEnsureMeta.userMsg.id,
                    chat_id: chatId,
                    user_id: user.id,
                    role: "user",
                    content: chatEnsureMeta.userMsg.content,
                    position: chatEnsureMeta.userPosition ?? Math.max(0, assistantPosition - 1),
                  });
                }
                if (!sameReply()) return;
                const { error: saveErr } = await (earlyReply ?? insertReply());
                if (saveErr) {
                  console.error("Cloud save assistant message error:", saveErr);
                }
                if (!sameReply()) return;
                await supabase.from("chats").update({ updated_at: nowIso }).eq("id", chatId);
                if (user.id.startsWith("local_")) void refreshChats();
              } catch (e) {
                console.error("Cloud save chat error:", e);
              } finally {
                if (savingChatIdRef.current === chatId) {
                  savingChatIdRef.current = null;
                }
                pendingLocalMsgIdsRef.current.delete(asst.id);
                if (chatEnsureMeta?.userMsg) pendingLocalMsgIdsRef.current.delete(chatEnsureMeta.userMsg.id);
                replayMessagesRef.current?.(chatId);
              }
            })();
          }
        }
      }
    }
  };

  const [githubRequest, setGithubRequest] = useState("");
  useEffect(() => setGithubRequest(""), [user?.id, activeChatId]);
  const sendChat = async (text: string) => {
    if (chatVoice.isRecording) chatVoice.stop();
    const localIntent=localFeatureIntent(text);
    if(localIntent&&!originSelected){openChatTool(localIntent,text.trim());return;}
    if(localChatTool)return;
    if(historySelection===activeChatId&&activeChatId&&(loadingChatId===activeChatId||historyUnavailable)&&!messages.length){
      toast.info(lang==="ru"?"Подождите восстановления истории или повторите загрузку.":"Wait for chat history or try loading it again.");
      return;
    }
    const trimmed = text.trim();
    if (typeof navigator !== "undefined" && navigator.onLine === false) { toast.error(t("You are offline. Your draft is still here.")); return; }
    if (attachments.some((a) => a.parsing)) return;
    if ((!trimmed && !attachments.length) || isSending) return;
    if (isLocked) { setProfileOpen(true); return; }
    if(origin9MilanSelected&&!origin9MilanAvailable){toast.info(lang==="ru"?"Origin 9B V5 недоступна. Выберите другую модель явно.":"Origin 9B V5 is unavailable. Select another model explicitly.");return;}
    if(originSelected && attachments.length){toast.info(lang==="ru"?"Origin пока поддерживает только текст.":"Origin currently supports text only.");return;}

    // These are local editors, not model tools. Only an explicit launch opens
    // one. Do not send drafts or attachments to it automatically.
    if (!originSelected && user && !attachments.length) {
      const studio = trimmed.match(/^(?:(?:открой|запусти|open|launch)\s+(?:igseek\s+)?|igseek\s+|\/)(ученик|teachback|playbook|плейбук)[.!]?$/iu)?.[1];
      if (studio) {
        const play = /^(playbook|плейбук)$/iu.test(studio);
        if (play && !requireTool("playbook")) return;
        dismissChatKeyboard(composerRef.current);
        setInput("");
        const scope = { owner: user.id, chat: activeChatId };
        if (play) setPlaybook(scope);
        else setTeachback(scope);
        return;
      }
    }

    const guided=!originSelected&&isGuidedRequest(trimmed);
    if(guided && !requireTool("guided"))return;
    if(!originSelected&&interactiveFeatureIntent(trimmed)==="audit" && !requireTool("audit_document"))return;
    if(guided && (attachments.length || webSearch || (displayPlan!=="free" && researchEnabled()) || (councilMode && subscriptionState.isPro))){
      toast.info(lang==="ru"?"Для развилки отправьте цель без вложений и других режимов.":"Start a decision rewind without attachments or other modes.");return;
    }
    if(guided && guidedGoal(trimmed) && !verifiedOwner){requireSpaceAuth();return;}
    const setupCast = !originSelected && !attachments.length && !webSearch && !(councilMode && subscriptionState.isPro) &&
      !(displayPlan!=="free" && researchEnabled()) && isCastText(trimmed, CAST_LIMITS.topic) && castIntent(trimmed) === "explicit";
    if(setupCast && !requireTool("cast"))return;
    if (!originSelected && !guided && !setupCast && !attachments.length && !getGitHubConnection() && githubLookup(trimmed)) {
      if (!user || isGuest) { setAuthOpen(true); return; }
      dismissChatKeyboard(composerRef.current);
      setGithubRequest(trimmed);
      setInput("");
      return;
    }

    dismissChatKeyboard(composerRef.current);
    const currentAttachments = [...attachments];
    for(const a of currentAttachments) if(a.deferredLibraryFile) void addFileToUnifiedLibrary(a.deferredLibraryFile,{taskTitle:a.name}).catch(()=>{});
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
      reasoning: !originToolPreviewSelected && thinking ? "" : undefined,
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
    chatArrivalTickets.current = new Set([userMsg.id, assistantMsg.id]);
    setMessages([...nextMessages, assistantMsg]);
    setInput("");
    setAttachments([]);
    stickToBottomRef.current = true;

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
      // Queue both rows locally before waiting for either network acknowledgement.
      const ensureState: { title: string; userMsg?: ChatMessage; userPosition?: number } = { title };
      chatEnsureMeta = ensureState;
      preSavePromise = (async () => {
        const header = isNewChat
          ? supabase.from("chats").insert({ id:targetChatId, user_id:targetUserId, title, chat_type:"chat", updated_at:nowIso })
          : Promise.resolve({error:null});
        const entry = supabase.from("chat_messages").insert({
          id: userMsg.id,
          chat_id: targetChatId,
          user_id: targetUserId,
          role: "user",
          content: userMsg.content,
          position: positionBase,
        });
        const [{error:createErr}, {error:userMsgErr}] = await Promise.all([header,entry]);
        if (!createErr) ensureState.title = "";
        if (!userMsgErr) pendingLocalMsgIdsRef.current.delete(userMsg.id);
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
  };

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
        if(job.backgroundDispatched&&job.backgroundOwner)void cancelBackgroundChat(job.backgroundOwner,job.assistantMsg.id);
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
      reasoning: !originToolPreviewSelected && thinking ? "" : undefined,
      timestamp: new Date().toLocaleTimeString(localeFor(lang), { hour: "2-digit", minute: "2-digit" }),
    };
    pendingLocalMsgIdsRef.current.add(assistantMsg.id);
    for (const id of removedIds) {
      if(user?.id)forgetBackgroundJob(user.id,{id});
      if(user?.id&&activeChatId)forgetGuided(user.id,"chat",activeChatId,id);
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


  // Teachback never reads the transcript; the dialog owns the entire unsaved deck.
  const [teachback, setTeachback] = useState<{owner:string; chat:string|null} | null>(null);
  const teachbackInScope = !!teachback && !!user && teachback.owner===user.id && teachback.chat===activeChatId && tab==="chat" && !isSending && !isLocked;
  useEffect(() => { if (teachback && !teachbackInScope) setTeachback(null); }, [teachback,teachbackInScope]);

  // Playbook runs are ephemeral and scoped to the current account and chat.
  // Mounting, editing and accepting never call the provider; only Run does.
  const [playbook, setPlaybook] = useState<{owner:string; chat:string|null} | null>(null);
  const playbookInScope = displayPlan!=="free" && !!playbook && playbook.owner===user?.id && playbook.chat===activeChatId && tab==="chat" && !isSending && !isLocked;
  useEffect(() => {if (playbook && !playbookInScope) setPlaybook(null);}, [playbook,playbookInScope]);
  const playbookFreeBasic = !!playbook && playbookInScope && !isGuest && subscriptionState.plan==="free" &&
    !subscriptionState.isPro && !subscriptionState.isUltra && !subscriptionState.proof && !ultraModel &&
    !getStoredSubscriptionProof(playbook.owner);
  const submitPlaybook = async (input:PlaybookStepInput, signal:AbortSignal):Promise<string> => {
    const current=subscriptionFirebaseAuth.currentUser;
    const inScope=()=>!!playbook && !signal.aborted && editScope.current.owner===playbook.owner &&
      editScope.current.tab==="chat" && editScope.current.chat===playbook.chat &&
      activeChatIdRef.current===playbook.chat && subscriptionFirebaseAuth.currentUser===current;
    if (!playbookInScope || !current || current.isAnonymous || current.uid!==playbook?.owner || !inScope()) throw new Error("401");
    const token=await current.getIdToken();
    if (!token || !inScope()) throw new Error("401");
    const proof=getStoredSubscriptionProof(current.uid);
    // Keep same-origin hosting authentication (e.g. a protected deployment).
    // App identity remains the explicit, server-verified Firebase Bearer token.
    const response=await fetch("/api/playbook-step",{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
      headers:{"content-type":"application/json",authorization:"Bearer "+token,...(proof?{"x-igseek-sub-proof":proof}:{})},
      body:JSON.stringify({workspace:"chat",textOnly:true,model,reasoningEffort:subscriptionState.isPro?effort:"low",
        ...(playbookFreeBasic && !proof ? {freeBasic:true}:{}),...(subscriptionState.isUltra && ultraModel ? {ultraModel}:{}),...input})});
    if (!response.ok) throw new Error(String(response.status));
    const data=await response.json();
    if (!inScope() || typeof data?.output!=="string") throw new Error("invalid");
    return data.output;
  };
  const [revisionSource, setRevisionSource] = useState<{owner:string; chat:string; id:string; qid:string; question:string; original:string}|null>(null);
  const revisionTrigger = useRef<HTMLButtonElement|null>(null);
  const openRevisionRef = useRef<(id:string, trigger:HTMLButtonElement)=>void>(()=>{});
  openRevisionRef.current = (id,trigger) => {
    if (!user || !activeChatId || tab!=="chat" || isSending || isLocked) return;
    const i=messages.findIndex(m=>m.id===id), a=messages[i], q=messages[i-1];
    if (!a || !q || streamingMsgIds.has(a.id) || !isRevisionMessage(q,"user") || !isRevisionMessage(a,"assistant")) return;
    if (!requireTool("revision")) return;
    revisionTrigger.current=trigger;
    setRevisionSource({owner:user.id,chat:activeChatId,id:a.id,qid:q.id,question:q.content,original:a.content});
  };
  const openRevision = useCallback((id:string,trigger:HTMLButtonElement)=>openRevisionRef.current(id,trigger),[]);
  const revisionIndex=revisionSource?messages.findIndex(m=>m.id===revisionSource.id):-1;
  const revisionInScope=displayPlan!=="free" && !!revisionSource && revisionSource.owner===user?.id && revisionSource.chat===activeChatId && tab==="chat" && !isSending && !isLocked &&
    revisionIndex>0 && messages[revisionIndex-1].id===revisionSource.qid && messages[revisionIndex-1].content===revisionSource.question &&
    messages[revisionIndex].content===revisionSource.original && isRevisionMessage(messages[revisionIndex-1],"user") && isRevisionMessage(messages[revisionIndex],"assistant");
  useEffect(()=>{ if (revisionSource && !revisionInScope) setRevisionSource(null); },[revisionSource,revisionInScope]);
  const submitRevision=async (input:RevisionCase,signal:AbortSignal) => {
    const current=subscriptionFirebaseAuth.currentUser, source=revisionSource;
    const inScope=()=>!!source && !signal.aborted && editScope.current.owner===source.owner && editScope.current.tab==="chat" && editScope.current.chat===source.chat && activeChatIdRef.current===source.chat && subscriptionFirebaseAuth.currentUser===current;
    if(!revisionInScope || !current || current.isAnonymous || current.uid!==source?.owner || !inScope()) throw new Error("401");
    const token=await current.getIdToken(); if(!token || !inScope())throw new Error("401");
    const proof=getStoredSubscriptionProof(current.uid);
    const response=await fetch("/api/air-revision",{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
      headers:{"content-type":"application/json",authorization:"Bearer "+token,...(proof?{"x-igseek-sub-proof":proof}:{})},
      body:JSON.stringify({workspace:"chat",textOnly:true,model,reasoningEffort:subscriptionState.isPro?effort:"low",...(subscriptionState.isUltra && ultraModel?{ultraModel}:{}),...input})});
    if(!response.ok)throw new Error(String(response.status));
    const data=await response.json();
    if(!inScope() || !isRevisionText(data?.revision,MAX_REVISION_ORIGINAL)) throw new Error("invalid");
    return data.revision as string;
  };
  const requestEditDestination = (id:string, draft:string) => {
    const index = messages.findIndex(m=>m.id===id && m.role==="user");
    if (index<0 || !user || !activeChatId || isSending || !draft.trim()) {
      if (isSending) toast.info(lang==="ru"?"Сначала дождитесь окончания ответа.":"Wait for the current reply to finish.");
      return;
    }
    setForkError("");
    setEditChoice({owner:user.id,chat:activeChatId,id,draft,oldText:messages[index].content,tail:messages.slice(index+1).map(m=>m.id)});
  };
  // Older bubbles are memoized; always resolve edits against the latest visible conversation.
  const destinationRef = useRef(requestEditDestination);
  destinationRef.current = requestEditDestination;
  const chooseEditDestination = useCallback((id:string,draft:string)=>destinationRef.current(id,draft),[]);
  const submitEditDestination = async (fork:boolean) => {
    if (!editChoice || !user || forkLock.current) return;
    const {owner,chat,id,draft,oldText,tail} = editChoice;
    const current=()=>editScope.current.owner===owner && editScope.current.tab==="chat" && editScope.current.chat===chat && activeChatIdRef.current===chat;
    const index=messages.findIndex(m=>m.id===id && m.role==="user");
    if (!current() || isSending || index<0 || messages[index].content!==oldText ||
        messages.length!==index+1+tail.length || tail.some((v,i)=>messages[index+1+i].id!==v)) {
      setEditChoice(null);
      toast.error(lang==="ru"?"Чат изменился. Откройте редактирование заново.":"The chat changed. Reopen the editor."); return;
    }
    if (isLocked) {setEditChoice(null);setProfileOpen(true);return;}
    if (!fork) {setEditChoice(null); await editMessage(id,draft); return;}
    if (input.trim() || attachments.length) {
      setForkError(lang==="ru"?"В поле ввода уже есть черновик. Сохраните или отправьте его перед созданием нового чата.":"There is already a composer draft. Save or send it before creating a new chat.");return;
    }
    forkLock.current=true; setForkBusy(true);setForkError("");
    try {
      const title=(lang==="ru"?"Ветка: ":"Branch: ")+chatTitleFrom(draft);
      // Keep the new IDs stable while this dialog remains open, including a retry
      // after the server committed but its receipt did not get back to the phone.
      const branch=preparedFork.current?.choice===editChoice ? preparedFork.current.branch : prepareEditBranch(messages,id,draft,title);
      if(preparedFork.current?.choice!==editChoice && acquisitionOfThread(chat)){
        Object.assign(branch.header,{id:acquisitionBranchId(chat,branch.header.id)});
      }
      preparedFork.current={choice:editChoice,branch};
      if (isGuest) {
        persistGuestBranch(window.localStorage,GUEST_STORE_KEY,chat,branch);
      } else {
        if(subscriptionFirebaseAuth.currentUser?.uid!==owner) throw new BranchFailure("unavailable");
        const {persistAccountBranch}=await import("@/lib/chat-edit-branch-cloud");
        await persistAccountBranch(owner,chat,branch,current);
      }
      if (!current()) return;
      setChats(prev=>[branch.header,...prev.filter(c=>c.id!==branch.header.id)]);
      setActiveChatId(branch.header.id); activeChatIdRef.current=branch.header.id;
      setMessages(branch.rows.map(({id,role,content})=>({id,role,content})));
      setInput(branch.draft);setEditChoice(null);preparedFork.current=null;
      toast.success(lang==="ru"?"Новый чат создан. Проверьте и отправьте вопрос.":"New chat created. Review and send your question.");
    } catch (e) {
      if(!current())return;
      const code=e instanceof BranchFailure?e.message:"save";
      setForkError(code==="text"?(lang==="ru"?"Эту переписку нельзя перенести как простой текст. Исходный чат не изменён.":"This conversation cannot be copied as plain text. The original is unchanged."):
        code==="size"?(lang==="ru"?"Для новой ветки подходит до 60 предыдущих сообщений и 160 000 символов.":"A branch supports up to 60 previous messages and 160,000 characters."):
        code==="changed"?(lang==="ru"?"Исходный чат изменился. Откройте его заново.":"The original changed. Reopen it before trying again."):
        (lang==="ru"?"Не удалось подтвердить сохранение нового чата. Исходный чат не изменён.":"Could not confirm storage for the new chat. The original is unchanged."));
    } finally {forkLock.current=false;setForkBusy(false);}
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
      reasoning: !originToolPreviewSelected && thinking ? "" : undefined,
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
        if(job.backgroundDispatched&&job.backgroundOwner)void cancelBackgroundChat(job.backgroundOwner,job.assistantMsg.id);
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
      if(user?.id)forgetBackgroundJob(user.id,{id});
      if(user?.id&&activeChatId)forgetGuided(user.id,"chat",activeChatId,id);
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

  // Sharing and Cast require the same verified account which owns the source.
  // Never reuse a cached token if Firebase has switched or signed out.
  const verifiedOwner = user?.id && !isGuest && subscriptionFirebaseAuth.currentUser?.uid === user.id &&
    !subscriptionFirebaseAuth.currentUser?.isAnonymous ? user.id : null;
  const getSpaceToken = useCallback(async () => {
    const current = subscriptionFirebaseAuth.currentUser;
    if (!current || current.uid !== user?.id || current.isAnonymous || isGuest) return "";
    try {
      const token = await current.getIdToken();
      return subscriptionFirebaseAuth.currentUser === current ? token : "";
    } catch { return ""; }
  }, [user?.id, isGuest]);
  const requireSpaceAuth = useCallback(() => setAuthOpen(true), []);
  const clearSpaceDraft = useCallback(() => setSpaceDraft(null), []);
  const openSpaceDraft = useCallback((draft:SpacePublicationDraft) => {
    const current = subscriptionFirebaseAuth.currentUser;
    if (!verifiedOwner || !current || current.uid !== verifiedOwner || current.isAnonymous || editScope.current.owner !== verifiedOwner) {
      requireSpaceAuth(); return;
    }
    setSpaceDraft({owner: verifiedOwner, draft});
    setTab("space");
  }, [verifiedOwner, requireSpaceAuth, setTab]);
  const importAcquiredChat: ImportSpaceChat = async ({id}) => {
    if(input.length||attachments.length){
      toast.info(lang==='ru'?'В чате остался черновик. Сохраните или отправьте его перед открытием копии.':'There is a draft in your chat. Save or send it before opening this copy.');
      throw Error('space_import_draft');
    }
    const account=subscriptionFirebaseAuth.currentUser;
    const current=()=>!!verifiedOwner && !!account && !account.isAnonymous && account.uid===verifiedOwner &&
      subscriptionFirebaseAuth.currentUser===account && ownerRef.current===verifiedOwner && editScope.current.tab==='space';
    const chatId=await openAcquiredChat(id,getSpaceToken,current);
    if(!current()||deletedChatIdsRef.current.has(chatId))throw Error('space_import_deleted');
    // The regular scoped chat listener loads the buyer's snapshot (or subsequent
    // edits). Never hydrate from listing text or dispatch the composer/model.
    await loadChat(chatId,true);
  };
  const guidedComposer=useRef({input,hasFiles:!!attachments.length,busy:isSending});
  guidedComposer.current={input,hasFiles:!!attachments.length,busy:isSending};
  const castContext: CastCardContext = useMemo(() => ({
    useGuidedDraft:(draft:string)=>{
      const state=guidedComposer.current;
      if(!verifiedOwner || editScope.current.tab!=="chat" || editScope.current.chat!==activeChatId ||
        ownerRef.current!==verifiedOwner || subscriptionFirebaseAuth.currentUser?.uid!==verifiedOwner ||
        state.input.length || state.hasFiles || state.busy || !composerRef.current || composerRef.current.value.length) return false;
      setInput(prev=>prev.length?prev:draft);return true;
    },
    isCurrentOwner:()=>!!verifiedOwner && ownerRef.current===verifiedOwner && subscriptionFirebaseAuth.currentUser?.uid===verifiedOwner && !subscriptionFirebaseAuth.currentUser?.isAnonymous,
    getToken:getSpaceToken, ownerId:verifiedOwner, scopeId:activeChatId, onRequireAuth:requireSpaceAuth,
    model, reasoningEffort:subscriptionState.isPro ? effort : "low",
    freeBasic:!subscriptionState.isPro&&!subscriptionState.isUltra,
    ...(subscriptionState.isUltra && ultraModel ? {ultraModel} : {}), workspace:"chat",
  }), [getSpaceToken, verifiedOwner, activeChatId, requireSpaceAuth, model, effort, subscriptionState.isPro, subscriptionState.isUltra, ultraModel]);
  const onPublishImage = useCallback(async (image:GeneratedImage) => {
    if (!verifiedOwner) { requireSpaceAuth(); return; }
    const sourceChat = activeChatId;
    if (!sourceChat || chatHistoryOwner !== verifiedOwner || editScope.current.chat !== sourceChat) return;
    const snapshot = await buildSpaceImageSnapshot(image.dataUrl);
    if (editScope.current.owner !== verifiedOwner || editScope.current.chat !== sourceChat || editScope.current.tab !== "chat") return;
    if (!snapshot) { toast.error(lang === "ru" ? "Не удалось подготовить изображение для Space" : "Image cannot be prepared for Space"); return; }
    openSpaceDraft({title:lang === "ru" ? "Изображение IGseek" : "IGseek image", snapshot});
  }, [verifiedOwner, requireSpaceAuth, activeChatId, chatHistoryOwner, lang, openSpaceDraft]);

  if (!hydrated || !authReady) {
    return (
      <TContext.Provider value={t}>
        <div className="flex min-h-screen w-full items-center justify-center bg-background text-foreground">
          <div role="status" aria-label="IGseek" className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            <span className="text-xs text-muted-foreground uppercase tracking-widest">IGseek</span>
          </div>
        </div>
      </TContext.Provider>
    );
  }

  if (!user && tab === "space") {
    return (
      <TContext.Provider value={t}>
        <div className="seek-root">
          <main className="seek-shell" data-page="space">
            <Header title="Space" back={() => setTab("chat")} />
            <div className="seek-scroll"><div className="seek-secondary">
              <Suspense fallback={<div role="status">Space…</div>}>
                <SpaceView getToken={getSpaceToken} isGuest draft={null} onClearDraft={clearSpaceDraft}
                  onRequestAuth={requireSpaceAuth} lang={lang} />
              </Suspense>
            </div></div>
          </main>
          <AnimatePresence>{authOpen && <AuthModal onClose={() => setAuthOpen(false)} onAuthed={() => {void syncSessionNow();}} />}</AnimatePresence>
        </div>
      </TContext.Provider>
    );
  }

  if (!user) {
    return (
      <TContext.Provider value={t}>
        <main className="ig-auth-screen">
          <AuthCard
            onSuccess={() => syncSessionNow()}
          />
        </main>
      </TContext.Provider>
    );
  }


  const go = (target: Destination) => {
    setMobileNavOpen(false);
    setSettingsOpen(false);
    if((target==="video" && !requireTool("video")) || (target==="wave" && !requireTool("voice")))return;
    switch (target) {
      case "settings":
        setLangOpen(false);
        setSettingsOpen(true);
        break;
      case "skills":
        setTab("chat");
        setSkillsOpen(true);
        break;
      case "memory":
        setMemoryOpen(true);
        setMemoryPulse(0);
        break;
      case "video":
        setVideoStudioOpen(true);
        break;
      case "assistant":
        setTab("assistant");
        break;
      default:
        setTab(target);
    }
  };
  const showMenu = () => {
    if (chatLayout === "new" && railHidden && tab === "chat" && window.matchMedia("(min-width: 1080px)").matches) {
      setRailHidden(false);
    } else {
      setMobileNavOpen(true);
    }
  };
  const startChat = () => {
    newChat();
    go("chat");
  };
  const showModel = () => setModelSheetOpen(true);
  const saved = Boolean(chats.find((c) => c.id === activeChatId)?.is_saved);
  const exportChat = () => {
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
  };
  const chooseFromLibrary = () =>
    openLibraryPicker((item) => {
      const resolvedUrl = item.resolvedDataUrl || toBase64DataUrlFromItem(item) || item.dataUrl || "";
      const isImg = item.type === "image";
      const approxBytes = item.content ? item.content.length : Math.round((resolvedUrl.length * 3) / 4);
      const looksCorrupted =
        typeof item.content === "string" &&
        (item.content.startsWith("PK\u0003\u0004") ||
          item.content.startsWith("PK\\x03\\x04") ||
          ((item.content.includes("word/document.xml") ||
            item.content.includes("ppt/slides/slide") ||
            item.content.includes("xl/workbook.xml")) &&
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
        /\.(docx?|docm|dotx|dotm|odt|ott|ods|ots|odp|otp|rtf|xlsx?|xlsm|xlsb|xltx|xltm|pptx?|pptm|ppsx|ppsm|potx|potm|pdf|fb2|epub|d|di)$/i.test(
          item.name,
        );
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
                  a.id === newAttId ? { ...a, parsedContent: res.content, parsing: false } : a,
                ),
              );
              return;
            }
          } catch {}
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
    });
  const toggleThinking = () => {
    if (!isAuthed) {
      setAuthOpen(true);
      return;
    }
    if (isLocked) {
      setProfileOpen(true);
      return;
    }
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
  };
  const toggleCouncil = () => {
    if (!isAuthed) {
      setAuthOpen(true);
      return;
    }
    if (isLocked) {
      setProfileOpen(true);
      return;
    }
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
  };
  const enhance = async () => {
    if (!isAuthed) {
      setAuthOpen(true);
      return;
    }
    if (isLocked) {
      setProfileOpen(true);
      return;
    }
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
        toast.error(
          data?.error || (lang === "ru" ? "Не удалось усилить промпт" : "Failed to enhance prompt"),
        );
        return;
      }
      const enhanced = typeof data?.enhanced === "string" ? data.enhanced.trim() : "";
      if (enhanced) {
        setInput(enhanced);
        toast.success(lang === "ru" ? "✨ Промпт усилен!" : "✨ Prompt enhanced!");
      }
    } catch {
      toast.error(
        lang === "ru" ? "Ошибка сети при усилении промпта" : "Network error while enhancing prompt",
      );
    } finally {
      setIsEnhancingPrompt(false);
    }
  };
  const pickFiles = (source: "camera" | "photo" | "files", system = false) => {
    if (source === "camera" && !system && typeof navigator.mediaDevices?.getUserMedia === "function") {
      const stream = openCamera();
      // The dialog subscribes in an effect, which may run after an immediate denial.
      void stream.catch(() => {});
      setCamera(stream);
      return;
    }
    const field = fileInputRef.current;
    if (!field) return;
    field.accept = source === "files" ? "*/*" : "image/*";
    field.multiple = source !== "camera";
    if (source === "camera") field.setAttribute("capture", "environment");
    else field.removeAttribute("capture");
    field.click();
  };
  const detail = (section: typeof profileInitialTab) => {
    setSettingsOpen(false);
    openProfileTab(section);
  };
  const changeChatLayout = (value: NewChatLayout) => {
    setRailHidden(false);
    chooseLayout(value);
    if (!isGuest) {
      void supabase.from("profiles").update({ new_chat_layout: value }).eq("id", user.id);
    }
  };
  const Drawer: typeof NewWorkspaceDrawer = chatLayout === "old" ? WorkspaceDrawer : NewWorkspaceDrawer;
  const newChatVisible = tab === "chat" && messages.length === 0 && !historySelection;
  const pickWelcomePrompt = (prompt: string) => {
    setInput(prev => prev.trim() ? prev + "\n" + prompt : prompt);
    composerRef.current?.focus();
  };
  const chatActions = [
    { icon: Search, label: chatFindTitle(lang), run: () => chatFindRef.current?.open() },
    { icon: SquarePen, label: t("New chat"), run: startChat },
    {
      icon: Bookmark,
      label: t(saved ? "Unsave chat" : "Save chat"),
      disabled: !activeChatId,
      run: () => {
        if (activeChatId) void toggleSaveChat(activeChatId, !saved);
      },
    },
    { icon: Download, divider: true, label: t("Export chat") + " (.md)", run: exportChat },
    { icon: Share2, label: lang === "ru" ? "Опубликовать в Space" : "Publish to Space", spacePublish: "chat" as const,
      disabled: !activeChatId || !messages.length || isSending || isLocked,
      run: async () => {
        if (!verifiedOwner) { requireSpaceAuth(); return; }
        if (chatHistoryOwner !== verifiedOwner || !activeChatId || editScope.current.chat !== activeChatId ||
          editScope.current.tab !== "chat" || isSending || isLocked) return;
        const snapshot = buildSpaceChatSnapshot(messages,verifiedOwner);
        if (!snapshot) {
          toast.info(lang === "ru" ? "Нет подходящего текста или диалог слишком длинный для Space." : "No shareable text or the conversation exceeds Space limits.");
          return;
        }
        const sourceCopyId=acquisitionOfThread(activeChatId);
        if(sourceCopyId){
          // Cannot discard lineage on the normal Share path, including an edited
          // fork. Do not offer publication as original when quotas/read fail.
          try{
            const [{getSpaceCopy},{copyToDraft}]=await Promise.all([import("@/lib/space-client"),import("@/components/space/SpaceMarket")]);
            const copy=await getSpaceCopy(sourceCopyId,await getSpaceToken());
            if(editScope.current.chat!==activeChatId||editScope.current.tab!=="chat"||ownerRef.current!==verifiedOwner||subscriptionFirebaseAuth.currentUser?.uid!==verifiedOwner)return;
            if(copy.id!==sourceCopyId||copy.kind!=="chat"||copy.remainingQuantity<1)throw Error('space_resale_unavailable');
            openSpaceDraft({...copyToDraft(copy),snapshot});
          }catch{
            if(editScope.current.chat===activeChatId&&editScope.current.tab==="chat"&&ownerRef.current===verifiedOwner)toast.info(lang==="ru"?"Не удалось подтвердить право на перепубликацию. Проверьте копию и её лимиты в Space.":"Resale rights could not be confirmed. Check your copy and its limits in Space.");
          }
          return;
        }
        openSpaceDraft({title:lang === "ru" ? "Диалог IGseek" : "IGseek conversation", snapshot});
      },
    },
    { icon: Bot, divider: true, label: t("AI Model"), run: showModel },
  ];

  return (
    <CreatorPersonalizationContext.Provider value={creatorPersonalization}>
    <TContext.Provider value={t}>
    <div
      className="seek-root"
      data-workspace-interface={chatLayout === "new" ? "signature" : "classic"}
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
      {teachback && teachbackInScope && <Suspense fallback={null}><TeachbackStudio key={JSON.stringify([teachback.owner,teachback.chat])}
        ru={lang==="ru"} close={()=>setTeachback(null)} restoreFocus={()=>composerRef.current?.form?.querySelector<HTMLButtonElement>("button.seek-plus")?.focus({preventScroll:true})}/></Suspense>}
      {playbook && playbookInScope && <Suspense fallback={null}><PlaybookStudio key={JSON.stringify([playbook.owner,playbook.chat])}
        ru={lang==="ru"} canAsk={!!subscriptionFirebaseAuth.currentUser && !isGuest && !subscriptionFirebaseAuth.currentUser.isAnonymous && subscriptionFirebaseAuth.currentUser.uid===user.id}
        modelLabel={(subscriptionState.isUltra && ultraModel ? ultraModel : modelLabel) + (playbookFreeBasic ? " · Free · Low" : "")}
        timeoutMs={subscriptionState.isPro && (effort==="medium" || effort==="high" || effort==="xhigh") ? 90_000 : 30_000}
        request={submitPlaybook} close={()=>setPlaybook(null)} restoreFocus={()=>composerRef.current?.form?.querySelector<HTMLButtonElement>("button.seek-plus")?.focus({preventScroll:true})}/></Suspense>}
      {revisionSource && revisionInScope && <ReplyRevisionLab key={JSON.stringify([revisionSource.owner,revisionSource.chat,revisionSource.id])}
        ru={lang==="ru"} question={revisionSource.question} original={revisionSource.original}
        canAsk={!!subscriptionFirebaseAuth.currentUser && !isGuest && !subscriptionFirebaseAuth.currentUser.isAnonymous && subscriptionFirebaseAuth.currentUser.uid===user.id}
        request={submitRevision} close={()=>setRevisionSource(null)} restoreFocus={()=>{const el=revisionTrigger.current;if(el?.isConnected)el.focus({preventScroll:true});}} />}
      <EditDestinationDialog open={Boolean(editChoice && editChoice.owner===user.id && editChoice.chat===activeChatId && tab==="chat")}
        ru={lang==="ru"} following={editChoice?.tail.length??0} busy={forkBusy} error={forkError}
        onClose={()=>{if(!forkLock.current)setEditChoice(null);}} onBranch={()=>void submitEditDestination(true)} onReplace={()=>void submitEditDestination(false)} />
      {tab==="chat" && <DeepResearchAddon lang={lang} plan={displayPlan} requestAccess={()=>requireTool("deep_research")} key={`deep-research:${user.id}`} scope={JSON.stringify([user.id,activeChatId])} />}
      <Drawer
        userName={user.name}
        key={`workspace-drawer:${user.id}`}
        open={mobileNavOpen}
        openDrawer={showMenu}
        railHidden={railHidden}
        hideRail={() => {
          setRailHidden(true);
          document.querySelector<HTMLElement>("[data-workspace-menu]")?.focus({ preventScroll: true });
        }}
        close={() => setMobileNavOpen(false)}
        go={go}
        newChat={startChat}
        active={tab}
        history={{
          files: drawerFiles,
          activeChatId: tab === "engine" ? activeEngineChatId : tab === "chat" ? activeChatId : null,
          chats,
          projects,
          loading: chatsLoading,
          engineChatIds,
          isGenerating: (id) => generatingChatIds.has(id) || engineGeneratingChatIds.has(id),
          onSelect: (id, engine) => {
            setMobileNavOpen(false);
            if (engine) {
              setActiveEngineChatId(id);
              setTab("engine");
            } else {
              void loadChat(id);
            }
          },
          onRename: renameChat,
          onSave: toggleSaveChat,
          onDelete: (chat) => {
            setMobileNavOpen(false);
            setConfirmConfig({
              title: t("Delete chat"),
              itemLabel: chat.title || t("New chat"),
              description: t("Chat and all messages will be deleted from this device and IGseek cloud."),
              confirmLabel: t("Delete"),
              cancelLabel: t("Cancel"),
              variant: "danger",
              onConfirm: () => deleteChat(chat.id),
            });
          },
        }}
      />
      <SettingsView
          open={settingsOpen}
          section={String(langOpen)}
          close={() => (langOpen ? setLangOpen(false) : setSettingsOpen(false))}
          info={() => go("docs")}
          groups={
            langOpen
              ? [
                  LANGUAGES.map((l) => ({
                    icon: Languages,
                    label: l.native,
                    detail: l.code === lang ? "✓" : "",
                    run: () => {
                      setLang(l.code);
                      setLangOpen(false);
                    },
                  })),
                ]
              : [
                  [
                    {
                      icon: CircleUserRound,
                      label: t("Account"),
                      detail: user.name,
                      run: () => detail("account"),
                    },
                    {
                      icon: Sparkles,
                      label: subscriptionState.isPro ? "IGseek Pro" : t("Upgrade to IGseek Pro"),
                      accent: true,
                      run: () => detail("subscription"),
                    },
                  ],
                  [
                    {
                      icon: SlidersHorizontal,
                      label: t("Customize IGseek"),
                      hint: t("Agents, style and response length"),
                      run: () => detail("settings"),
                    },
                  ],
                  [
                    {
                      icon: theme === "dark" ? Moon : Sun,
                      label: t("Interface"),
                      detail: t(theme === "dark" ? "Dark" : "Light"),
                      run: () => detail("personalization"),
                    },
                    {
                      icon: Languages,
                      label: t("Language"),
                      detail: LANGUAGES.find((l) => l.code === lang)?.native,
                      run: () => setLangOpen((v) => !v),
                    },
                    {
                      icon: Bot,
                      label: t("AI Model"),
                      run: () => {
                        setSettingsOpen(false);
                        showModel();
                      },
                    },
                    {
                      icon: NotebookText,
                      label: t("Memory"),
                      detail: memoryPulse ? "+" + memoryPulse : undefined,
                      run: () => go("memory"),
                    },
                    {
                      icon: Bell,
                      label: t("Notifications"),
                      run: () => {
                        detail("settings");
                        requestAnimationFrame(() =>
                          document.querySelector("[data-push-settings]")?.scrollIntoView(),
                        );
                      },
                    },
                    { icon: AudioLines, label: "Wave", run: () => go("wave") },
                    {
                      icon: Search,
                      label: t("Quick actions"),
                      run: () => {
                        setSettingsOpen(false);
                        window.dispatchEvent(new Event("igseek:open-quick-actions"));
                      },
                    },
                  ],
                ]
          }
      />
      <main className="seek-shell" data-page={tab} data-new-chat={newChatVisible ? "true" : undefined}
        data-chat-layout={newChatVisible && !localChatTool ? chatLayout : undefined}>
        <WorkspaceShortcuts
          key={user.id}
          uid={user.id}
          t={t}
          actions={[
            ...navPrimary.map(({ id, label, icon }) => ({ id, icon, label: t(label), run: () => go(id) })),
            { id: "flow", icon: List, label: t("Assistant: Plans"), run: () => setTab("assistant", "plans") },
            ...(["projects", "skills", "assistant", "video", "memory", "settings"] as const).map((id, i) => ({
              id,
              icon: [FolderClosed, BookOpen, Bot, Film, Brain, SlidersHorizontal][i],
              label: t(["Projects", "Skills", "Assistant", "Video Studio", "Memory", "Settings"][i]),
              run: () => go(id),
            })),
          ]}
        />
        {tab === "more" ? (
          <More
            go={go}
            menu={showMenu}
            extra={
              <div className="seek-links">
                <TrailerDialog />
                <PWAInstallButton />
              </div>
            }
          />
        ) : tab === "library" || tab === "projects" ? (
          <LibraryView
            key={tab}
            libTab={tab === "library" ? "files" : "projects"}
            back={() => go("more")}
            projects={projects}
            chats={chats}
            onCreateProject={createProject}
            onRenameProject={renameProject}
            onDeleteProject={deleteProject}
            onAssignChat={assignChatToProject}
            onOpenChat={(id) => {
              go("chat");
              void loadChat(id);
            }}
            onOpenEngineChat={(id) => {
              setActiveEngineChatId(id);
              setTab("engine");
            }}
            onCreateEngineChatInProject={createEngineChatInProject}
            onCreateRegularChatInProject={createRegularChatInProject}
            engineChatIds={engineChatIds}
            userId={user?.id ?? null}
            onRequestConfirm={setConfirmConfig}
          />
        ) : (
          <>
            {tab === "chat" ? (
              <>
              <Header
                menu={showMenu}
                holdMenu={() => setHomeAssistOpen(true)}
                chooseModel={showModel}
                freedomSelected={freedomSelected}
                wave={() => go("wave")}
                actions={messages.length ? chatActions : undefined}
              />
              <ChatFindBar key={JSON.stringify([user.id, activeChatId])} ref={chatFindRef} lang={lang} scope={scrollContainerRef} revision={messages} />
              </>
            ) : (
              tab === "plugins" ? null : tab === "assistant" ? (
                <Header menu={showMenu} title={t("Assistant")} holdMenu={() => setHomeAssistOpen(true)}
                  identity={
                    <div className="ig-assistant-header-identity">
                      <h1 className="sr-only">{t("Assistant")}</h1>
                      <AssistantFoxMascot state={foxActivity.state} detail={foxActivity.detail} lang={lang} ownerId={isGuest ? null : user.id}
                        isPro={subscriptionState.isPro} isUltra={Boolean(subscriptionState.isUltra)} onOpenTasks={openFoxTasks} />
                    </div>
                  }
                />
              ) : (
                <Header
                  back={() => go("more")}
                  title={t(navPrimary.find((item) => item.id === tab)?.label || "IGseek")}
                >
                  <button onClick={() => go("settings")} aria-label={t("Settings")}>
                    <SlidersHorizontal />
                  </button>
                </Header>
              )
            )}
            <div
              ref={scrollContainerRef}
              className={tab === "engine" || tab === "assistant" ? "flex flex-col flex-1 min-h-0 overflow-hidden" : "seek-scroll"}
              data-scroll-container
              onScroll={(e) => {
                if (tab !== "chat") return;
                const el = e.currentTarget;
                const distanceFromBottom = Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight);
                if (distanceFromBottom <= 3) stickToBottomRef.current = true;
                else if (el.scrollTop < lastChatScrollTop.current - 0.5) {
                  stickToBottomRef.current = false;
                  stopChatTail();
                }
                lastChatScrollTop.current = el.scrollTop;
                const shouldShow = !stickToBottomRef.current && distanceFromBottom > 48;
                setShowScrollToBottom((prev) => (prev === shouldShow ? prev : shouldShow));
              }}
            >
              <div
                className={
                  tab === "chat"
                    ? "seek-chat"
                    : tab === "engine" || tab === "assistant"
                      ? "flex h-full flex-col min-h-0 w-full max-w-5xl mx-auto"
                      : "seek-secondary"
                }
              >
                {newChatVisible && !localChatTool && chatLayout === "old" && prefsHydrated &&
                  !isGuest && !needsAccentOnboarding && (
                    <SignatureNotice key={user.id} owner={user.id} onEnable={() => changeChatLayout("new")} />
                  )}
                <AnimatePresence mode="wait">
                  {tab === "chat" &&
                    (messages.length === 0 && historySelection===activeChatId && activeChatId ? (
                      <div key={`loading:${activeChatId}`} role="status" className="p-6 text-center text-sm opacity-70">
                        {loadingChatId===activeChatId?(lang==="ru"?"Восстанавливаем историю диалога…":"Restoring chat history…"):
                          historyUnavailable?(lang==="ru"?"История пока недоступна.":"History is temporarily unavailable."):
                          (lang==="ru"?"В диалоге пока нет сообщений.":"No messages in this chat yet.")}
                        {historyUnavailable&&<button type="button" className="ml-1 underline" onClick={()=>void loadChat(activeChatId,true)}>{lang==="ru"?"Повторить":"Retry"}</button>}
                      </div>
                    ) : messages.length === 0 && localChatTool ? null : newChatVisible && chatLayout === "new" ? (
                      <NewChatWelcome
                        key={`start:${user.id}:${welcomeVisit}`}
                        theme={theme}
                        onPick={pickWelcomePrompt}
                        show={!apkRuntime || welcomeCards}
                      />
                    ) : messages.length === 0 ? (
                      <Welcome
                        key={`welcome:${user.id}:${welcomeVisit}`}
                        ownerId={user.id}
                        historyTitles={welcomeTitles}
                        historyReady={chatHistoryOwner === user.id}
                        show={!apkRuntime || welcomeCards}
                        onPick={pickWelcomePrompt}
                      />
                    ) : (
                      <div key="chat" className="seek-feed" ref={setChatFeed}>
                        {messages.map((m,idx) => (
                          <MessageBubble
                            key={m.id}
                            message={m}
                            isLatest={idx === messages.length - 1}
                            originalRequest={m.tabTransitions?.length && messages[idx-1]?.role==="user" && !messages[idx-1].images?.length ? messages[idx-1].content : undefined}
                            arrivalTickets={chatArrivalTickets}
                            onRevision={!isSending && !isLocked && activeChatId && isRevisionMessage(m,"assistant") && isRevisionMessage(messages[idx-1],"user") ? openRevision:undefined}
                            archiveOwner={user?.id}
                            castContext={castContext}
                            onPublishImage={onPublishImage}
                            isStreamingLast={streamingMsgIds.has(m.id)}
                            isPro={subscriptionState.isPro}
                            onOpenSubscription={() => openProfileTab("subscription")}
                            onEdit={chooseEditDestination}
                            onUpdateText={updateMessageText}
                            onDelete={deleteMessage}
                            onRegenerate={regenerateMessage}
                            onSelectVariant={selectMessageVariant}
                            disableRegenerate={isSending}
                            onStopBackground={stopStreaming}
                          />
                        ))}
                        <div aria-hidden="true" />
                      </div>
                    ))}
                  {tab === "space" && (
                    <TabWrap key="space">
                      <Suspense fallback={<div role="status" className="p-3 text-muted-foreground">Space…</div>}>
                        <SpaceView accountId={verifiedOwner} getToken={getSpaceToken} isGuest={!verifiedOwner} onImportChat={verifiedOwner ? importAcquiredChat : undefined}
                          draft={verifiedOwner && spaceDraft?.owner === verifiedOwner ? spaceDraft.draft : null}
                          onClearDraft={clearSpaceDraft} onRequestAuth={requireSpaceAuth} lang={lang} />
                      </Suspense>
                    </TabWrap>
                  )}
                  {tab === "plugins" && (
                    <TabWrap key="plugins">
                      <PluginsView
                        onSettings={() => go("settings")}
                        onChat={() => go("chat")}
                        onMore={() => go("more")}
                        isGuest={isGuest}
                        onRequireAuth={() => setAuthOpen(true)}
                      />
                    </TabWrap>
                  )}
                  {tab === "assistant" && (
                    <TabWrap key="assistant" className="flex h-full min-h-0 flex-1 flex-col">
                      <AssistantWorkspace
                        key={user.id}
                        mode={assistantMode}
                        onModeChange={next => setTab("assistant", next)}
                        prepareConversation={foxTasksOpen}
                        conversation={
                          <Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-[var(--ig-fg-3)]">{t("Assistant")}…</div>}>
                            <AssistantChatView
                              devicePairCode={devicePairCode}
                              clearDevicePairCode={() => setDevicePairCode("")}
                              remoteThreads={assistantIndex && assistantIndex.uid === user?.id ? assistantIndex.threads : EMPTY_ASSISTANT_THREADS}
                              key={user?.id ?? "guest"}
                              uid={user?.id ?? null}
                              isPro={subscriptionState.isPro}
                              isUltra={Boolean(subscriptionState.isUltra)}
                              isGuest={isGuest}
                              lang={lang}
                              model={model}
                              ultraModel={ultraModel}
                              freedomSelected={freedomSelected}
                              effort={subscriptionState.isPro ? effort : "low"}
                              onOpenPro={() => openProfileTab("subscription")}
                              controlsHost={foxControlsHost}
                              onFoxActivity={setFoxActivity}
                              onCloseFoxMenu={() => setFoxTasksOpen(false)}
                              onReturnToConversation={() => setTab("assistant", "conversation")}
                              onRequireAuth={() => setAuthOpen(true)}
                              onOpenModel={showModel}
                              onSelectEffort={setEffort}
                              onOpenEngine={() => setTab("engine")}
                            />
                          </Suspense>
                        }
                        plans={
                          <FlowView
                            userId={user?.id ?? null}
                            requestedTask={requestedFlowTask}
                            onLiveTaskId={setLiveFlowTaskId}
                            isAuthed={isAuthed}
                            onRequireAuth={() => setAuthOpen(true)}
                            onOpenLibrary={() => setTab("library")}
                            projects={projects}
                            chats={chats}
                            onCreateProject={createProject}
                            agent={agent}
                            model={model}
                          />
                        }
                      />
                    </TabWrap>
                  )}

                  {tab === "saved" && (
                    <TabWrap key="saved">
                      <SavedView
                        isAuthed={isAuthed}
                        onRequireAuth={() => setAuthOpen(true)}
                        chats={chats.filter((c) => c.is_saved)}
                        onOpenChat={(id) => {
                          go("chat");
                          void loadChat(id);
                        }}
                        onUnsave={(id) => {
                          void toggleSaveChat(id, false);
                        }}
                        onOpenLibrary={() => setTab("library")}
                        onOpenLibraryPicker={() =>
                          openLibraryPicker((item) => {
                            const resolvedUrl =
                              item.resolvedDataUrl || toBase64DataUrlFromItem(item) || item.dataUrl || "";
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
                                        ? {
                                            parsedContent: item.content
                                              ? `[File] **${item.name}** (из Library):\n\n${item.content.slice(0, 80000)}`
                                              : `[Attachment] **${item.name}**`,
                                          }
                                        : {}),
                                    },
                                  ],
                            );
                            setTab("chat");
                            toast.success(`${t("Attached from Library:")} ${item.name}`);
                          })
                        }
                      />
                    </TabWrap>
                  )}

                  {tab === "engine" && (
                    <TabWrap key="engine" className="h-full min-h-0 flex flex-col flex-1">
                      <EngineView
                        admit={requireTool}
                        key={user.id}
                        onPublishApp={(html) => {
                          if (editScope.current.tab !== "engine") return;
                          if (!verifiedOwner) { requireSpaceAuth(); return; }
                          const snapshot = buildSpaceAppSnapshot(html,verifiedOwner);
                          if (!snapshot) {
                            toast.error(lang === "ru" ? "Уберите личные данные, ключи и внешние ссылки из приложения или уменьшите его размер." : "Remove private details, keys and external links from the app, or reduce its size.");
                            return;
                          }
                          openSpaceDraft({title:lang === "ru" ? "Приложение Engine" : "Engine app", snapshot});
                        }}
                        incomingDraft={engineDraft}
                        clearIncomingDraft={setEngineDraft}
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
                        onSaveEngineChat={(
                          id,
                          title,
                          userText,
                          asstText,
                          currentFiles,
                          currentMessages,
                          targetProjectId,
                        ) => {
                          if (deletedChatIdsRef.current.has(id)) return;
                          markEngineChatId(id);
                          const now = new Date().toISOString();
                          const existingChat = chats.find((c) => c.id === id);
                          const resolvedProjectId =
                            targetProjectId !== undefined
                              ? targetProjectId
                              : (existingChat?.project_id ?? null);
                          setChats((prev) => {
                            const exists = prev.find((c) => c.id === id);
                            const effectiveProjectId =
                              targetProjectId !== undefined ? targetProjectId : (exists?.project_id ?? null);
                            if (exists) {
                              return prev.map((c) =>
                                c.id === id
                                  ? {
                                      ...c,
                                      updated_at: now,
                                      title: title || c.title,
                                      project_id: effectiveProjectId,
                                    }
                                  : c,
                              );
                            }
                            return [
                              { id, title, updated_at: now, is_saved: false, project_id: effectiveProjectId },
                              ...prev,
                            ];
                          });

                          try {
                            window.localStorage.setItem(
                              `igseek:engine_proj_${id}`,
                              JSON.stringify({
                                files: currentFiles,
                                chatMessages: currentMessages,
                                title,
                                updatedAt: now,
                              }),
                            );
                          } catch {}

                          if (isGuest || user?.id === GUEST_ID) {
                            const store = readGuestStore();
                            const exists = store.chats.find((c) => c.id === id);
                            const effectiveProjectId =
                              targetProjectId !== undefined ? targetProjectId : (exists?.project_id ?? null);
                            if (!exists) {
                              store.chats.unshift({
                                id,
                                title,
                                updated_at: now,
                                is_saved: false,
                                project_id: effectiveProjectId,
                              });
                            } else {
                              store.chats = store.chats.map((c) =>
                                c.id === id
                                  ? {
                                      ...c,
                                      updated_at: now,
                                      title: title || c.title,
                                      project_id: effectiveProjectId,
                                    }
                                  : c,
                              );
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
                              const { data: existing } = await supabase
                                .from("chats")
                                .select("id, project_id")
                                .eq("id", id)
                                .maybeSingle();
                              const effectiveProjectId =
                                targetProjectId !== undefined
                                  ? targetProjectId
                                  : (existing?.project_id ?? null);
                              if (existing) {
                                await supabase
                                  .from("chats")
                                  .update({
                                    title,
                                    updated_at: now,
                                    project_id: effectiveProjectId,
                                    chat_type: "engine",
                                  })
                                  .eq("id", id);
                              } else {
                                await supabase
                                  .from("chats")
                                  .insert({
                                    id,
                                    title,
                                    user_id: user.id,
                                    updated_at: now,
                                    project_id: effectiveProjectId,
                                    chat_type: "engine",
                                  });
                              }
                            })();
                          }
                        }}
                      />
                    </TabWrap>
                  )}
                  {tab === "wave" && (
                    <TabWrap key="wave">
                      {displayPlan==="free" ? <button className="m-4 rounded-xl border p-4" onClick={()=>requireTool("voice")}>
                        Wave · {tierNotice(lang,"Pro")}
                      </button> : <WaveLiveCall
                        onGoToChat={() => setTab("chat")}
                        onOpenLibrary={() => setTab("library")}
                        nativeLayout={apkRuntime}
                        lang={lang}
                        model={model}
                        agent={agent}
                      />}
                    </TabWrap>
                  )}
                  {tab === "local" && (
                    <TabWrap key="local">
                      <LocalModelsView />
                    </TabWrap>
                  )}
                  {tab === "docs" && (
                    <TabWrap key="docs">
                      <DocsView onOpenLibrary={() => setTab("library")} />
                    </TabWrap>
                  )}
                </AnimatePresence>
                {localChatTool && <LocalFeaturePanel key={chatToolScope+localChatTool.tool}
                  tool={localChatTool.tool} en={lang!=="ru"} owner={activeChatId?verifiedOwner:null} scopeId={"chat/"+(activeChatId??"new")}
                  sources={localChatTool.tool==="canon" && verifiedOwner && chatHistoryOwner===verifiedOwner && activeChatId && selectionCurrent(verifiedOwner,activeChatId,selectionGeneration) && loadingChatId!==activeChatId && !historyUnavailable
                    ? canonDialogueSources(messages.filter(m=>isRevisionMessage(m,m.role)),lang!=="ru") : undefined}
                  initialRequest={localChatTool.request} onClose={()=>{setChatTool(null);requestAnimationFrame(()=>composerRef.current?.focus({preventScroll:true}));}}/>}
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

            {tab === "chat" && !localChatTool && (
              <div className="seek-input-area">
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
                          followChatTail(true);
                        }}
                        aria-label={t("Scroll to bottom")}
                        className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/90 dark:border-white/15 bg-white/95 dark:bg-[#1a1a1f]/95 text-zinc-700 dark:text-zinc-200 shadow-sm hover:bg-zinc-100 dark:hover:bg-[#24242b] transition-colors cursor-pointer"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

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
                {input.trim() && !attachments.length && !isSending && (
                  <button type="button" className="seek-engine-copy" onClick={() => {
                    setEngineDraft(input);
                    setActiveEngineChatId(null);
                    setTab("engine");
                  }}>
                    <Code2 size={16} aria-hidden />
                    {lang === "ru" ? "Скопировать в Engine" : "Copy to Engine"}
                  </button>
                )}
                {githubRequest && <GitHubLookup key={githubRequest} text={githubRequest} ru={lang === "ru"} close={() => setGithubRequest("")} />}
                {origin9MilanSelected&&<p data-testid="origin9-milan-preview-note" role="status" style={{fontSize:"0.75rem",opacity:0.72,textAlign:"center",margin:"0 0 0.35rem"}}>{origin9MilanAvailable?(isSending?(lang==="ru"?"Origin V5 формирует ответ · появится целиком":"Origin V5 is generating · full response will appear"):(lang==="ru"?"Закрытый тест V5 · текст и 6 инструментов чтения/расчёта":"Private V5 preview · text and 6 read/calculation tools")):(lang==="ru"?"V5 недоступна · переключите модель вручную":"V5 unavailable · choose another model manually")}</p>}
                <Composer
                  field={composerRef}
                  value={input}
                  change={setInput}
                  send={() => sendChat(input)}
                  busy={isSending}
                  stop={stopStreaming}
                  disabled={attachments.some((a) => a.parsing)}
                  recording={chatVoice.isRecording}
                  transcribing={chatVoice.isTranscribing}
                  mic={() => chatVoice.toggle()}
                  attach={originToolPreviewSelected?undefined:pickFiles}
                  expand={() => setComposerLongTextOpen(true)}
                  tray={
                    attachments.length > 0 ? (
                      <ComposerAttachmentsTray
                        attachments={attachments}
                        onRemove={removeAttachment}
                        embedded
                      />
                    ) : null
                  }
                  model={
                    origin9MilanSelected ? "Origin 9B · V5" : origin14Selected ? "Origin 14B" : origin9Selected ? "Origin 9B" : modelLabel.replace("IGseek ", "") +
                    " · " +
                    (agent === "universal"
                      ? (() => {
                          const eff = subscriptionState.isPro ? effort : "low";
                          if (eff === "none") return t("None");
                          if (eff === "minimal") return t("Minimal");
                          if (eff === "medium") return t("Medium");
                          if (eff === "high") return t("High");
                          if (eff === "xhigh") return t("Max");
                          return t("Low");
                        })()
                      : AGENTS.find((a) => a.id === agent)?.name)
                  }
                  choose={showModel}
                  research={!originToolPreviewSelected}
                  researchAllowed={displayPlan!=="free"}
                  admit={requireTool}
                  shortcuts={originToolPreviewSelected || messages.length || githubRequest ? undefined : [
                    { icon: FolderClosed, label: t("Projects"), run: () => go("projects") },
                    { icon: Code2, label: "Engine", run: () => go("engine") },
                  ]}
                  plugins={originToolPreviewSelected?[
                    ...origin14ToolActions(lang==="ru",setInput,()=>composerRef.current?.focus()),
                    {icon:Bot,label:t("AI Model"),run:showModel}]:[
                    {
                      icon: ImageIcon,
                      label: t("Create image"),
                      chip: t("Image"),
                      run: () => {
                        setInput(t("Create an image of ") + input.replace(/^@/, ""));
                        composerRef.current?.focus();
                      },
                    },
                    {
                      icon: Globe,
                      label: t("Web search"),
                      chip: t("Search"),
                      selected: webSearch,
                      run: () => setWebSearch((v) => !v),
                    },
                    { icon: Library, divider: true, label: t("Library"), chip: true, run: chooseFromLibrary },
                  ]}
                  extraPlugins={originToolPreviewSelected ? undefined : [
                    { icon: GitBranch, label: "GitHub", run: () => !user || isGuest ? setAuthOpen(true) : setGithubRequest("GitHub") },
                    {
                      icon: Film,
                      feature:"create_vector_animation", label: lang==="ru"?"Векторная анимация":"Vector animation",
                      run: () => { setInput(prev=>(lang==="ru"?"Создай интерактивную векторную анимацию: ":"Create an interactive vector animation: ")+prev.trim());composerRef.current?.focus(); },
                    },
                    { icon: BookOpen, label: t("Skills"), run: () => go("skills") },
                    { icon: BookOpen, label: lang==="ru"?"IGseek Ученик":"IGseek Teachback", disabled: isSending || isLocked, run: () => setTeachback({owner:user.id,chat:activeChatId}) },
                    { icon: BookOpen, feature:"canon", label: "IGseek Canon", disabled:isSending||isLocked, run:()=>openChatTool("canon") },
                    { icon: Layers, feature:"twin", label: "IGseek Twin", disabled:isSending||isLocked, run:()=>openChatTool("twin") },
                    { icon: Layers, feature:"playbook", label: "IGseek Playbook", disabled: isSending || isLocked, run: () => setPlaybook({owner:user.id,chat:activeChatId}) },
                    { icon: Brain, divider: true, feature:"council", label: t("Deep Reasoning"), selected: thinking, run: toggleThinking },
                    { icon: Users, feature:"council", label: t("AI Council"), selected: councilMode, run: toggleCouncil },
                    { icon: Film, feature:"video", label: t("Video Studio"), run: () => go("video") },
                    {
                      icon: Sparkles,
                      feature:"enhance_prompt", label: t("Enhance prompt"),
                      run: enhance,
                      disabled: isEnhancingPrompt || input.trim().length < 3,
                    },
                  ]}
                />
              </div>
            )}
          </>
        )}
      </main>

      <ApkModelAgentSheet
        open={modelSheetOpen}
        isPro={subscriptionState.isPro}
        isUltra={Boolean(subscriptionState.isUltra)}
        model={model}
        ultraModel={ultraModel}
        freedomSelected={freedomSelected}
        originAvailable={originAvailable}
        originSelected={origin9Selected}
        origin14Authorized={origin14Authorized}
        origin14Available={origin14Available}
        origin14Selected={origin14Selected}
        origin9MilanAuthorized={origin9MilanAuthorized}
        origin9MilanAvailable={origin9MilanAvailable}
        origin9MilanSelected={origin9MilanSelected}
        onSelectOrigin9Milan={()=>{if(origin9MilanAvailable&&user){setOriginAccount(null);setOrigin14Account(null);setOrigin9MilanAccount(user.id);setModelChoice("");try{localStorage.setItem("igseek:ultra_model","");}catch{}}}}
        onSelectOrigin14={()=>{if(origin14Available&&user){setOrigin9MilanAccount(null);setOriginAccount(null);setOrigin14Account(user.id);setModelChoice("");try{localStorage.setItem("igseek:ultra_model","");}catch{}}}}
        onSelectOrigin={()=>{if(originAvailable&&user){setOrigin9MilanAccount(null);setOrigin14Account(null);setOriginAccount(user.id);setModelChoice("");try{localStorage.setItem("igseek:ultra_model","");}catch{}}}}
        effort={subscriptionState.isPro ? effort : "low"}
        agent={agent}
        models={MODELS}
        agents={AGENTS}
        onClose={() => setModelSheetOpen(false)}
        onSelectModel={(next) => {setOrigin9MilanAccount(null);setOrigin14Account(null);setOriginAccount(null);setModel(next as ModelId);}}
        onSelectModelChoice={selectModelChoice}
        onSelectEffort={setEffort}
        onSelectAgent={(next) => setAgent(next as AgentId)}
        onOpenPro={() => openProfileTab("subscription")}
      />
      <AnimatePresence>{authOpen && <AuthModal onClose={() => setAuthOpen(false)} onAuthed={handleAuthed} />}</AnimatePresence>
      {camera && <CameraCapture initial={camera} close={() => setCamera(null)}
        nativeCapture={() => pickFiles("camera", true)} attach={file => void attachFiles([file])} />}
      {user && !isGuest && tab === "chat" && !camera && !assistantOpen && !profileOpen && !authOpen && <NotificationPermissionPrompt />}
      {showAssistantFox && <FoxTasksDialog
        key={`fox-tasks:${foxUid ?? "guest"}`}
        open={foxTasksOpen}
        onOpenChange={setFoxTasksOpen}
        uid={foxUid}
        en={lang !== "ru"}
        liveTaskId={foxUid ? liveFlowTaskId : null}
        returnFocusTo={foxTrigger}
        onSignIn={() => { setFoxTasksOpen(false); setAuthOpen(true); }}
        onOpenTask={openFoxPlan}
        mode={assistantMode}
        onChangeMode={next => setTab("assistant", next)}
        controlsRef={setFoxControlsHost}
      />}
      <HomeAssistOverlay
        open={homeAssistOpen}
        onClose={() => setHomeAssistOpen(false)}
        model={model}
        ultraModel={ultraModel}
        isUltra={Boolean(subscriptionState.isUltra)}
        onOpenInChat={({ userText, assistantText, imageDataUrl }) => {
          setTab("chat");
          const now = Date.now();
          setMessages((prev) => [
            ...prev,
            {
              id: `assist_u_${now}`,
              role: "user",
              content: imageDataUrl ? `![screen-selection.png](${imageDataUrl})\n\n${userText}` : userText,
            },
            {
              id: `assist_a_${now + 1}`,
              role: "assistant",
              content: assistantText,
            },
          ]);
        }}
      />
      <CreatorLoginPrompts ownerId={verifiedOwner}/>
      {assistantOpen && user && !isGuest && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-background/90 text-sm">{t("Loading assistant")}</div>}>
          <AssistantPanel onSignIn={() => { setAssistantOpen(false); setAuthOpen(true); }} key={user.id} nativeLayout={apkRuntime} onClose={() => setAssistantOpen(false)} />
        </Suspense>
      )}
      <AnimatePresence>
        {profileOpen && user && (
          <ProfileModal
            user={user}
            isGuest={isGuest}
            usageUid={usageUid}
            initialTab={profileInitialTab}
            newChatSetting={<NewChatSetting value={chatLayout} onChange={changeChatLayout} />}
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
      <SkillsCatalog open={skillsOpen} onClose={() => setSkillsOpen(false)} draft={input} onChange={setInput} t={t} />
      <VideoStudioModal
        isOpen={videoStudioOpen}
        onClose={() => setVideoStudioOpen(false)}
        initialPrompt={input}
      />
      <AnimatePresence>
        {user && !isGuest && needsAccentOnboarding && (
          <AccentOnboardingModal
            theme={theme}
            key={user.id}
            onConfirm={async (pickedAccent, layout) => {
              setRailHidden(false);
              chooseLayout(layout);
              setAccent(pickedAccent);
              applyAccent(pickedAccent, theme);
              pendingOnboardingUidRef.current = null;
              setNeedsAccentOnboarding(false);
              try {
                await supabase
                  .from("profiles")
                  .update({
                    accent: pickedAccent,
                    new_chat_layout: layout,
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
    </CreatorPersonalizationContext.Provider>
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
    <div className={`ig-tab-content ${className ?? ""}`}>{children}</div>
  );
}

function UserText({ text }: { text: string }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > 252);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="seek-bubble">
      <div ref={ref} data-folded={long && !expanded}>
        {text.replace(/\*\*(.+?)\*\*/g, "$1")}
      </div>
      {long && (
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t(expanded ? "Show less" : "Show more")}
          <ChevronDown size={15} />
        </button>
      )}
    </div>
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

function sanitizeMermaidSvg(rawSvg: string): string {
  if (typeof window === "undefined" || !rawSvg) return "";
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, "image/svg+xml");
    const svgEl = doc.querySelector("svg");
    if (!svgEl) return "";
    svgEl.querySelectorAll("script, iframe, object, embed, foreignObject, link, meta").forEach((el) => el.remove());
    const allEls = [svgEl, ...Array.from(svgEl.querySelectorAll("*"))];
    for (const el of allEls) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "xlink:href" || name === "src") &&
          (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html"))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return "";
  }
}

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
          securityLevel: "strict",
          fontFamily: "inherit",
        });
        const renderId = `${uniqueId.current}-${++renderSeqRef.current}`;
        const { svg: renderedSvg } = await mermaid.render(renderId, code);
        if (active) {
          setSvg(sanitizeMermaidSvg(renderedSvg));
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

const MARKDOWN_COMPONENTS = {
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
    const text = String(children ?? "");
    const raw = text.replace(/\n$/, "");
    if (inline || (!match && !text.includes("\n"))) {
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

const MemoMarkdown = memo(function MemoMarkdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return <AssistantMarkdown content={content} streaming={streaming} components={MARKDOWN_COMPONENTS} bare />;
});

const EngineMarkdown = memo(function EngineMarkdown({ content }: { content: string }) {
  return <AssistantMarkdown content={content} />;
});

function GeneratedImageCard({ image, onPublish }: { image: GeneratedImage; onPublish?: (image:GeneratedImage) => void }) {
  const t = useT();
  const ru=useLang()==="ru";
  if (!image?.dataUrl) return null;
  const download=async()=>{
    try {
      const file=generatedPictureFile(image.title||"image",image.dataUrl);
      const result=await saveChatFile(file);
      if(result==="unsupported")toast.error(ru?"Этот APK не сохраняет изображения. Откройте чат в браузере.":"This APK cannot save images. Open the chat in your browser.");
    } catch { toast.error(t("Download failed")); }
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
        {onPublish && <button type="button" data-space-publish="image"
          aria-label={ru ? "Опубликовать изображение в Space" : "Publish image to Space"}
          title={ru ? "Опубликовать изображение в Space" : "Publish image to Space"}
          onClick={() => onPublish(image)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04] text-muted-foreground hover:text-foreground">
          <Share2 className="h-4 w-4" />
        </button>}
        <button
          type="button"
          onClick={download}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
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
      validateWorkspaceAction("calendar", action, event.eventId);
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
        const busyBlocks: Array<{ start: string; end: string }> = busySlots(fb);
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
        const targetId = event.eventId!;
        await deleteCalendarEvent(targetId);
        window.dispatchEvent(new CustomEvent("igseek:local-reminders-updated"));
        setStatus("done");
        toast.success(t("Deleted from Google Calendar"));
        return;
      }

      if (action === "update") {
        const targetId = event.eventId!;
        const updated = await updateCalendarEvent(targetId, {
          summary: event.summary || undefined,
          description: event.description,
          location: event.location,
          start: event.start?.dateTime || event.start?.date ? event.start : undefined,
          end: event.end?.dateTime || event.end?.date ? event.end : undefined,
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
      if (action === "create") {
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



  const handleConfirm = async () => {
    setStatus("running");
    setErrorMsg(null);
    try {
      validateWorkspaceAction("tasks", action, task.taskId);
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
        const targetId = task.taskId!;
        await deleteGoogleTask(targetId, listId);
        setStatus("done");
        toast.success(t("Deleted from Google Tasks"));
        return;
      }

      if (action === "complete") {
        const targetId = task.taskId!;
        await updateGoogleTask(targetId, { status: "completed" }, listId);
        setStatus("done");
        toast.success(t("Task updated in Google Tasks"));
        return;
      }

      if (action === "update") {
        const targetId = task.taskId!;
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
      if (action === "create") {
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
      validateWorkspaceAction("gmail", action, email.messageId, email.to);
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
      if (next !== "granted") return;
    }
    const { delivered } = await triggerOrSchedulePushNotification({
      ...notification,
      id: notification.id + "-retry-" + Date.now(),
      delaySeconds: 0,
      scheduledAt: undefined,
    });
    if (!delivered) { toast.error(t("Notification delivery failed.")); return; }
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

function ImageGenerationPlaceholder({ title, prompt }: { title: string; prompt?: string }) {
  // The provider exposes a result, not percentages or rendering stages.
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="ig-studio-progress">
      <small>IGseek Studio · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</small>
      <strong className="line-clamp-3" title={prompt}>{prompt || title}</strong>
    </div>
  );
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
  utter.lang = replyLocale(cleaned, speechPreference() || readStoredLang());
  utter.rate = readReplySpeechRate();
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
  message, isLatest, originalRequest,
  arrivalTickets,
  onRevision,
  archiveOwner,
  castContext,
  onPublishImage,
  isStreamingLast,
  isPro = false,
  onOpenSubscription,
  onEdit,
  onUpdateText,
  onDelete,
  onRegenerate,
  onSelectVariant,
  disableRegenerate = false,
  onStopBackground,
}: {
  message: ChatMessage;
  isLatest: boolean;
  originalRequest?: string;
  arrivalTickets: { current: Set<string> };
  onRevision?: (id:string,trigger:HTMLButtonElement)=>void;
  archiveOwner?: string | null;
  castContext?: CastCardContext;
  onPublishImage?: (image:GeneratedImage) => void;
  isStreamingLast: boolean;
  isPro?: boolean;
  onOpenSubscription?: () => void;
  onEdit?: (id: string, text: string) => void;
  onUpdateText?: (id: string, text: string) => void;
  onDelete?: (id: string) => void;
  onRegenerate?: (id: string) => void;
  onSelectVariant?: (id: string, variantIdx: number) => void;
  disableRegenerate?: boolean;
  onStopBackground?:()=>void;
}) {
  // Sample just once per mounted row. History and later token renders stay still.
  const [freshArrival] = useState(() => arrivalTickets.current.has(message.id));
  useEffect(() => {
    if (freshArrival) arrivalTickets.current.delete(message.id);
  }, [arrivalTickets, freshArrival, message.id]);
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
  const [menuAnchor, setMenuAnchor] = useState<"button" | { current: { getBoundingClientRect: () => DOMRect } } | null>(null);
  const menuOpen = menuAnchor !== null;
  const [isHolding, setIsHolding] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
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
    setMenuAnchor(null);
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
  const historicalMessage = !isLatest && !isStreamingLast;
  const historicalReply = !isUser && historicalMessage;
  const [actionsRevealed, setActionsRevealed] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (actionsRevealed) footerRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [actionsRevealed]);
  useEffect(() => {
    if (!actionsRevealed) return;
    if (!historicalReply) {
      setActionsRevealed(false);
      return;
    }
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !bubbleRef.current?.contains(event.target) && !menuOpen) {
        setActionsRevealed(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (event.target as Element)?.closest?.(".seek-compose")) setActionsRevealed(false);
      if (event.key === "Escape" && !menuOpen && !longTextOpen && !variantPickerOpen && !document.querySelector('[role="dialog"]')) {
        setActionsRevealed(false);
      }
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [actionsRevealed, historicalReply, menuOpen, longTextOpen, variantPickerOpen]);
  const displayTextForCount = isUser ? stripAttachmentsForLineCount(message.content) : message.content;
  const [draft, setDraft] = useState(displayTextForCount);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editComposing = useRef(false);
  const syncEditHeight = useAutoResizeTextarea(editTextareaRef, draft, {
    maxViewportFraction: null,
    deps: [isEditing],
  });
  const showLongTextBtn = !isStreamingLast && isLongTextOverLimit(displayTextForCount);

  const copyableText = isUser
    ? displayTextForCount || message.content
    : message.content ||
      message.artifacts?.filter(a=>a.kind!=="guided_choices").map((a) => a.content).filter(Boolean).join("\n\n") ||
      "";

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;
    setIsHolding(false);
  };

  // Keep the native text / link interactions. Only a deliberate hold or
  // context click anchors the popover at a point within the message.
  useEffect(() => {
    if (!isHolding) return;
    window.addEventListener("pointerup", clearHoldTimer, true);
    window.addEventListener("pointercancel", clearHoldTimer, true);
    return () => {
      window.removeEventListener("pointerup", clearHoldTimer, true);
      window.removeEventListener("pointercancel", clearHoldTimer, true);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, [isHolding]);

  const openActionMenu = (x: number, y: number) => {
    if (isEditing || (!isUser && isStreamingLast && !message.content)) return;
    if (historicalReply) {
      setActionsRevealed(true);
    } else {
      setMenuAnchor({ current: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } });
    }
    window.getSelection()?.removeAllRanges();
    try { navigator.vibrate?.(12); } catch { /* Optional in embedded webviews. */ }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditing || menuOpen || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, [data-no-longpress]")) return;

    clearHoldTimer();
    const { clientX, clientY } = e;
    holdOriginRef.current = { x: e.clientX, y: e.clientY };
    setIsHolding(true);
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      holdOriginRef.current = null;
      setIsHolding(false);
      if (historicalReply && e.pointerType === "mouse" && window.getSelection()?.toString()) return;
      suppressClickRef.current = !historicalReply;
      suppressContextMenuUntilRef.current = Date.now() + 900;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 450);
      openActionMenu(clientX, clientY);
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
    if (historicalReply && Date.now() < suppressContextMenuUntilRef.current) {
      e.preventDefault();
      return;
    }
    if (isEditing || (historicalReply && window.getSelection()?.toString() && !isHolding)) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, [data-no-longpress]")) return;
    e.preventDefault();
    e.stopPropagation();
    if (menuOpen || Date.now() < suppressContextMenuUntilRef.current) return;
    clearHoldTimer();
    openActionMenu(e.clientX, e.clientY);
  };

  const handleCopyAction = async () => {
    setMenuAnchor(null);
    const ok = await copyTextToClipboard(copyableText);
    if (ok) {
      setCopiedInline(true);
      window.setTimeout(() => setCopiedInline(false), 1600);
      toast.success(t("Copied"));
    }
  };

  const handleEditAction = () => {
    suppressClickRef.current = false;
    setMenuAnchor(null);
    setDraft(displayTextForCount);
    setIsEditing(true);
  };

  const handleDeleteAction = () => {
    setMenuAnchor(null);
    onDeleteRef.current?.(message.id);
  };

  const messageActions = () => {
    const actions: WorkspaceAction[] = [];
    if (isUser && showLongTextBtn && !isLatest) actions.push({ label: t("Full text"), icon: Maximize2, run: () => setLongTextOpen(true) });
    if (isUser && onEdit) actions.push({ label: t("Edit message"), icon: Pencil, run: handleEditAction });
    if (copyableText.trim()) actions.push({ label: t("Copy"), icon: Copy, run: handleCopyAction });
    if (!isUser && !isStreamingLast) {
      if (onRegenerate) actions.push({
        label: isRu ? "Ещё раз" : t("Retry"), icon: RefreshCw, disabled: disableRegenerate,
        run: () => onRegenerateRef.current?.(message.id),
      });
      if (isPro ? variants.length > 1 : onRegenerate) actions.push({
        label: isPro ? (isRu ? `Варианты (${variants.length})` : `Versions (${variants.length})`)
          : (isRu ? "Варианты (Pro)" : "Versions (Pro)"),
        icon: HistoryIcon, run: openVariantHistory,
      });
    }
    if (onDelete) actions.push({ label: t("Delete"), icon: Trash2, danger: true, run: handleDeleteAction });
    return actions;
  };

  const submitEdit = () => {
    if (editComposing.current) return;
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
    message.limitCooldown || message.browserPreview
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
  const showFooterRow = (isLatest || actionsRevealed) && !isEditing && !isStreamingLast && Boolean(
    message.timestamp || copyableText.trim().length > 0 || showLongTextBtn || (isUser && onEdit) || (!isUser && onRegenerate) || onDelete
  );

  return (
    <div
      data-chat-arrival={freshArrival || undefined}
      data-role={message.role}
      className={`group flex w-full min-w-0 ${isUser ? "justify-end" : "justify-start"}`}
    >
      <MessagePopover.Root open={menuOpen} onOpenChange={open => setMenuAnchor(open ? "button" : null)}>
        {menuAnchor && menuAnchor !== "button" && <MessagePopover.Anchor virtualRef={menuAnchor} />}
        {menuOpen && <ActionMenuContent label={t("More")} actions={messageActions()}
          side="top" align={isUser ? "end" : "start"} />}

      {variantPickerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setVariantPickerOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="ig-reply-versions w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border p-4 sm:p-5 max-h-[82vh] flex flex-col"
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
        ref={bubbleRef}
        tabIndex={historicalMessage && !isEditing ? 0 : undefined}
        aria-label={historicalMessage ? t(isUser ? "User message" : "Assistant reply") : undefined}
        role={historicalMessage ? "group" : undefined}
        aria-expanded={historicalReply ? actionsRevealed : undefined}
        onKeyDown={event => {
          if (historicalMessage && !isEditing && event.target === event.currentTarget &&
              (event.key === "Enter" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
            event.preventDefault();
            if (isUser) {
              const rect = event.currentTarget.getBoundingClientRect();
              openActionMenu(rect.right, rect.top);
            } else {
              setActionsRevealed(true);
            }
          }
        }}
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
                  onCompositionStart={() => { editComposing.current = true; }}
                  onCompositionEnd={() => { editComposing.current = false; }}
                  onBlur={() => { editComposing.current = false; }}
                  onKeyDown={(e) => {
                    if (shouldSubmitTextareaOnEnter(e.nativeEvent, e.currentTarget, editComposing.current)) {
                      e.preventDefault(); submitEdit();
                    }
                    if (e.key === "Escape" && !isComposingTextareaKey(e.nativeEvent, editComposing.current)) {
                      setIsEditing(false); setDraft(displayTextForCount);
                    }
                  }}
                  rows={2}
                  enterKeyHint="enter"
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
                      {textParts.map((p, idx) => <UserText key={idx} text={p.text}/>)}
                    </div>

                    {showFooterRow && (
                      <div className="seek-user-options mt-0.5 pr-1 flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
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
          <div className="flex flex-col items-start min-w-0 w-full" data-guided-message="">
            <div className="min-w-0 w-full">
              <ToolProgress
                items={message.activities}
                waiting={!message.content && !hasAnyCards}
                reasoning={message.reasoning !== undefined}
                streaming={isStreamingLast}
                stopped={message.stopped}
              />
              {backgroundRunning(message.backgroundStatus,message.backgroundDeadline)&&<div className="my-2 flex items-center gap-2 text-sm text-muted-foreground"><span className="animate-pulse">●</span>{isRu?"Работает в фоне. Можно закрыть приложение.":"Running in the background. You can close the app."}<button className="underline" onClick={onStopBackground}>{isRu?"Остановить":"Stop"}</button></div>}
              {message.backgroundSaveFailed&&<div role="status" className="my-2 text-sm text-amber-600">{isRu?(message.backgroundLocalSaved?"Облачное сохранение не подтверждено. Ответ сохранён на этом устройстве.":"Облачное сохранение не подтверждено. Ответ виден только сейчас."):(message.backgroundLocalSaved?"Cloud save unconfirmed. Saved on this device.":"Cloud save unconfirmed. Keep or copy the visible reply.")}</div>}
              {message.browserPreview&&<AssistantBrowserPreview frame={message.browserPreview} en={!isRu}/>}
              {shouldRenderBubble && (
                <div
                  data-guided-fallback={isGuidedHistoryText(message.content)?"":undefined}
                  className="seek-answer"
                >
                  {message.reasoning && (
                    <div className="ig-analysis">
                      <button
                        type="button"
                        aria-expanded={showReasoning}
                        onClick={() => setShowReasoning((v) => !v)}
                      >
                        <Brain className="h-3.5 w-3.5 text-brand shrink-0" />
                        <span>{t("Thinking")}</span>
                        <ChevronDown size={16} />
                      </button>
                      {showReasoning && message.reasoning && (
                        <div>
                          {message.reasoning}
                        </div>
                      )}
                    </div>
                  )}
                  {message.content ? (
                    <div data-no-longpress={historicalReply && !actionsRevealed ? undefined : ""} className="min-w-0 max-w-full select-text">
                      <div className="prose prose-sm dark:prose-invert max-w-none min-w-0 text-[15px] leading-[1.6] break-words [overflow-wrap:anywhere] [word-break:break-word] prose-p:my-2 prose-p:leading-[1.6] prose-headings:mt-3 prose-headings:mb-1.5 prose-headings:font-semibold prose-headings:tracking-tight prose-headings:break-words prose-h1:text-lg prose-h2:text-base prose-h3:text-[15px] prose-a:text-brand">
                        {isGuidedHistoryText(message.content) ? <span className="whitespace-pre-wrap">{message.content}</span> : <MemoMarkdown content={message.content} streaming={isStreamingLast} />}
                        {isStreamingLast && !message.activities?.some(item => item.state === "running") && (
                          <span className="inline-block h-3.5 w-1.5 -mb-0.5 ml-0.5 animate-pulse rounded-[1px] bg-brand" />
                        )}
                      </div>
                    </div>
                  ) : (
                    !message.reasoning && !hasAnyCards && !message.stopped && !isStreamingLast && (
                        <div className="flex items-center gap-2 text-[13px] text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("No response received. Please try sending your request again.")}</span>
                        </div>
                    )
                  )}
                </div>
              )}

              {message.artifacts?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.artifacts.map((a) => (
                    <ArtifactCard key={a.id} messageId={message.role==="assistant"?message.id:undefined} artifact={a} archiveOwner={archiveOwner} t={t} castContext={castContext} />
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
                    <GeneratedImageCard key={img.id} image={img} onPublish={!isStreamingLast ? onPublishImage : undefined} />
                  ))}
                </div>
              ) : null}
              {message.webImages?.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.webImages.map((wi) => (
                    <WebImageCard key={wi.id} payload={wi} t={t} />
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
              {Array.isArray(message.tabTransitions) && message.tabTransitions.length ? (
                <div className="mt-2.5 space-y-2 w-full min-w-0">
                  {message.tabTransitions.slice(0,1).map((card,idx)=><TabRecommendationCard key={idx} value={card} origin="chat" requestText={originalRequest}/>)}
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
                <div ref={footerRef} className="seek-reply-options">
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
                  <div className="seek-buttons">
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
                    {copyableText.trim() && typeof navigator.share === "function" &&
                      <button title={t("Share")} onClick={()=>void navigator.share({text:copyableText}).catch(()=>{})}><Share2/></button>}
                    {!isUser && copyableText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isPro) {
                            toast.info(t("Reading AI replies aloud is available in IGseek Pro"));
                            onOpenSubscription?.();
                            return;
                          }
                          toggleSpeechForMessage(message.id, copyableText);
                        }}
                        title={t(isSpeaking ? "Stop reading aloud" : "Read aloud (Pro)")}
                        className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                          isSpeaking
                            ? "text-amber-600 bg-amber-500/15 dark:text-amber-400"
                            : "text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-white/[0.07]"
                        }`}
                      >
                        {isSpeaking ? <Square className="h-2.5 w-2.5 fill-current" /> : <Volume2 className="h-3 w-3" />}
                      </button>
                    )}
                    {!isUser && isPro && copyableText.trim().length > 0 && <ReplySpeechRate lang={lang} />}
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
                        <span className="sr-only">{isRu ? "Ещё раз" : t("Retry")}</span>
                      </button>
                    )}
                    <MessagePopover.Trigger title={t("More")} aria-label={t("More")}>
                      <EllipsisVertical aria-hidden="true" />
                    </MessagePopover.Trigger>
                  </div>
                  {onRevision && !isStreamingLast && <button type="button" aria-haspopup="dialog" className="mx-1 inline-flex min-h-9 items-center gap-1.5 rounded-xl px-2 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)]" onClick={e=>onRevision(message.id,e.currentTarget)}>
                    <SlidersHorizontal size={14} aria-hidden="true"/>{isRu?"Проверить правку":"Check a revision"}
                  </button>}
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
      </MessagePopover.Root>
    </div>
  );
}, (prev, next) =>
  prev.message === next.message &&
  prev.isLatest === next.isLatest &&
  prev.originalRequest === next.originalRequest &&
  prev.onRevision === next.onRevision &&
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
    <header className="ig-page-header ig-section-heading">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-foreground md:text-[28px]">
            {title}
          </h1>
          {badge && <span>{badge}</span>}
        </div>
        {description && (
          <p className="mt-1.5 max-w-xl text-[14px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="ig-page-actions">{actions}</div>}
    </header>
  );
}

function LockedShell({
  title,
  description,
  icon: Icon,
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
        badge={<Icon aria-hidden="true" size={20} />}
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



type ChatRow = { id: string; title: string; updated_at: string; is_saved: boolean; project_id: string | null };
type ProjectRow = { id: string; name: string; updated_at: string };

function LibraryView({
  libTab,
  back,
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
  libTab: "files" | "projects";
  back: () => void;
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
  const lang = useLang();
  const [adding, setAdding] = useState(false);
  const [projectFilter, setProjectFilter] = useState("all");
  const [fileQuery, setFileQuery] = useState("");
  const [listView, setListView] = useState(() => {
    try {
      return localStorage.getItem("igseek:library-layout") === "list";
    } catch {
      return false;
    }
  });
  const toggleLayout = () => {
    setListView(!listView);
    try {
      localStorage.setItem("igseek:library-layout", listView ? "grid" : "list");
    } catch {
      // The selected layout still works if browser storage is disabled.
    }
  };
  const [fileCategory, setFileCategory] = useState<"all" | "image" | "doc" | "artifact" | "flow">("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string; source: string } | null>(
    null,
  );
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
          body: JSON.stringify({
            action: "list_library",
            projectId: openProjectId || null,
            includeContent: true,
          }),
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
              })),
            );
          }
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [openProjectId, userId]);

  const openProject = openProjectId ? (projects.find((p) => p.id === openProjectId) ?? null) : null;
  const projectChats = useMemo(
    () => chats.filter((c) => c.project_id === openProjectId),
    [chats, openProjectId],
  );
  const unassignedChats = useMemo(() => chats.filter((c) => !c.project_id), [chats]);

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
            for (const a of m.artifacts) if (a.kind !== "guided_choices") flat.push({ ...a, chatId: c.id });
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
        for (const a of arr) if (a.kind !== "guided_choices") flat.push({ ...a, chatId: row.chat_id as string });
      }
      setArtifacts(flat);
    })();
    return () => {
      cancelled = true;
    };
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
      fromFlow?: boolean;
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
        fromFlow: ff.source === "flow",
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
        chatTitle: ff.source === "flow"
          ? `${t("Assistant: Plans")}${ff.taskTitle ? " · " + ff.taskTitle : ""}${projLabel ? ` (${projLabel})` : ""}`
          : projLabel || t("Library"),
        messageId: "",
        timestamp: ff.updatedAt,
        source: "flow",
        snippet: isDataUrl || isCorrupted ? ff.name : (ff.content || "").slice(0, 140),
        projectId: ff.projectId,
      });
    }

    const chatTitleMap = new Map<string, string>();
    chats.forEach((c) => chatTitleMap.set(c.id, c.title));

    const appendMessagesMedia = (
      chatId: string,
      msgs: Array<{ id: string; content?: string; images?: any[]; artifacts?: any[] }>,
    ) => {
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
            if (art.kind === "workspace_zip" || art.kind === "workspace_file" || art.kind === "schedule_scenario" || art.kind === "guided_choices") continue; // live downloads are not plaintext Library items
            list.push({
              id: art.id || `${m.id}_art`,
              name: art.title
                ? art.title.includes(".")
                  ? art.title
                  : `${art.title}.${art.language || "txt"}`
                : `${t("Artifact")}.txt`,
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
  }, [chats, projects, cloudMediaMsgs, userId, refreshKey, lang]);

  const filteredLibraryFiles = useMemo(() => {
    return allLibraryFiles.filter((item) => {
      const matchesSearch =
        !fileQuery.trim() ||
        item.name.toLowerCase().includes(fileQuery.trim().toLowerCase()) ||
        item.chatTitle.toLowerCase().includes(fileQuery.trim().toLowerCase());
      const matchesCat =
        fileCategory === "all" ||
        (fileCategory === "flow" ? item.fromFlow : item.type === fileCategory);
      return matchesSearch && matchesCat;
    });
  }, [allLibraryFiles, fileQuery, fileCategory]);

  const handleDownload = async (file: (typeof allLibraryFiles)[0]) => {
    try {
      await downloadBrowserFile(file.name || "attachment", file.dataUrl || file.url, file.content);
      toast.success(`${t("File downloaded:")} ${file.name}`);
    } catch (e: any) {
      toast.error(e?.message || t("Download failed"));
    }
  };

  const startInlineRename = (file: (typeof allLibraryFiles)[0]) => {
    setRenamingFileId(file.id);
    setRenamingFileName(file.name);
  };

  const commitInlineRename = async (file: (typeof allLibraryFiles)[0], rawName: string) => {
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
        const artifactsArr = m.artifacts?.map((art) =>
          art.title === file.name ? { ...art, title: clean } : art,
        );
        return { ...m, content, images, artifacts: artifactsArr };
      });
      writeGuestStore(store);
      toast.success(`${t("File renamed to:")} ${clean}`);
      setRefreshKey((k) => k + 1);
    }
  };

  const performDeleteFile = async (file: (typeof allLibraryFiles)[0]) => {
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
        const artifactsArr = m.artifacts?.filter(
          (art) => art.title !== file.name && `${art.title}.${art.language}` !== file.name,
        );
        return { ...m, content, images, artifacts: artifactsArr };
      });
      writeGuestStore(store);
      toast.success(`${t("File deleted:")} ${file.name}`);
      setRefreshKey((k) => k + 1);
    }
  };

  const handleDelete = (file: (typeof allLibraryFiles)[0]) => {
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
    if (p) {
      setOpenProjectId(p.id);
      setAdding(false);
      setFileQuery("");
    }
  };

  const upload = () => {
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
  };
  const visibleProjects = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(fileQuery.trim().toLowerCase()) &&
      (projectFilter === "all" ||
        chats.some(
          (c) =>
            c.project_id === p.id &&
            (projectFilter === "engine" ? engineChatIds?.has(c.id) : !engineChatIds?.has(c.id)),
        )),
  );
  const files = libTab === "files";
  return (
    <>
      <Header
        title={openProject?.name || t(files ? "Library" : "Projects")}
        back={
          openProject
            ? () => {
                setOpenProjectId(null);
                setAdding(false);
                setAddOpen(false);
              }
            : back
        }
      >
        {files && (
          <button
            onClick={toggleLayout}
            aria-label={t(listView ? "Grid view" : "List view")}
            title={t(listView ? "Grid view" : "List view")}
          >
            {listView ? <LayoutGrid /> : <List />}
          </button>
        )}
        <button
          aria-label={t(files || openProject ? "Upload to Library" : "Create project")}
          onClick={files || openProject ? upload : () => setAdding((v) => !v)}
        >
          <Plus />
        </button>
      </Header>
      {!openProject && (
        <div className="seek-filters">
          {(files
            ? [
                ["all", "All"],
                ["flow", "From plans"],
                ["image", "Images"],
                ["doc", "Docs & Code"],
                ["artifact", "Artifacts"],
              ]
            : [
                ["all", "All"],
                ["chat", "Chats"],
                ["engine", "Engine"],
              ]
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={(files ? fileCategory : projectFilter) === id}
              onClick={() => (files ? setFileCategory(id as typeof fileCategory) : setProjectFilter(id))}
            >
              {t(label)}
            </button>
          ))}
        </div>
      )}
      <div className="seek-scroll">
        <div className="seek-library">
          {previewFile && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
              onClick={() => setPreviewFile(null)}
            >
              <div
                className="w-full max-w-2xl rounded-2xl border border-border bg-background p-5 shadow-2xl space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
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
                      onClick={() =>
                        void downloadBrowserFile(previewFile.name, undefined, previewFile.content)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface-elevated transition-colors cursor-pointer"
                      title={t("Download")}
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("Download")}</span>
                    </button>
                    <button
                      aria-label={t("Close")}
                      onClick={() => setPreviewFile(null)}
                      className="rounded-lg p-1.5 hover:bg-surface-elevated text-muted-foreground hover:text-foreground cursor-pointer"
                    >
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

          {files ? (
            filteredLibraryFiles.length === 0 ? (
              <WorkspaceState
                kind="empty"
                title={t("No files found")}
                description={t("Attach files in chat or create documents in Assistant plans.")}
              />
            ) : (
              <div className="seek-files" data-list={listView}>
                {filteredLibraryFiles.map((file) => {
                  const typeLabel =
                    file.type === "image"
                      ? file.source === "generated"
                        ? t("AI Art")
                        : t("Photo")
                      : file.fromFlow
                        ? t("Assistant: Plans")
                        : file.type === "artifact"
                          ? t("Artifact")
                          : t("Document");
                  const preview = () => {
                    if (file.type === "image") {
                      if (file.chatId && chats.some((c) => c.id === file.chatId)) onOpenChat(file.chatId);
                      else void handleDownload(file);
                      return;
                    }
                    const rawSrc =
                      file.content &&
                      !file.content.startsWith("data:") &&
                      !file.content.startsWith("PK\u0003\u0004")
                        ? file.content
                        : "";
                    if (rawSrc || !file.dataUrl) {
                      setPreviewFile({ name: file.name, content: rawSrc || "", source: file.chatTitle });
                      return;
                    }
                    setPreviewFile({
                      name: file.name,
                      content: "Извлечение текста документа...",
                      source: file.chatTitle,
                    });
                    void (async () => {
                      try {
                        const { decodeBase64DataUrlToBytes, isRichDocumentExtension } =
                          await import("@/lib/word-parser");
                        const decoded = decodeBase64DataUrlToBytes(file.dataUrl || "");
                        if (
                          decoded &&
                          (isRichDocumentExtension(file.name) || file.name.toLowerCase().endsWith(".pdf"))
                        ) {
                          const { parseAttachment } = await import("@/lib/file-parsers");
                          const res = await parseAttachment(
                            new File([new Uint8Array(decoded.bytes)], file.name, { type: decoded.mime }),
                          );
                          setPreviewFile({ name: file.name, content: res.content, source: file.chatTitle });
                          return;
                        }
                      } catch {}
                      setPreviewFile({
                        name: file.name,
                        content: file.content || "(бинарный файл — скачайте для просмотра)",
                        source: file.chatTitle,
                      });
                    })();
                  };
                  return (
                    <article key={file.id}>
                      <button className="seek-file-thumb" aria-label={file.name} onClick={preview}>
                        {file.type === "image" && file.dataUrl ? (
                          <img alt="" src={file.dataUrl} />
                        ) : (
                          <span className="seek-file-type" aria-hidden="true">
                            {file.type === "artifact" ? <Code2 /> : <FileText />}
                            {file.name.match(/\.([a-z0-9]{1,6})$/i)?.[1]}
                          </span>
                        )}
                      </button>
                      <div>
                        {renamingFileId === file.id ? (
                          <input
                            autoFocus
                            aria-label={t("Rename")}
                            value={renamingFileName}
                            onChange={(e) => setRenamingFileName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") e.currentTarget.blur();
                              if (e.key === "Escape") setRenamingFileId(null);
                            }}
                            onBlur={() => void commitInlineRename(file, renamingFileName)}
                          />
                        ) : (
                          <button className="seek-file-name" onClick={preview} title={file.name}>
                            {file.name}
                          </button>
                        )}
                        <small>{typeLabel}</small>
                        <ActionMenu
                          actions={[
                            {
                              label: t("Download file"),
                              icon: Download,
                              run: () => void handleDownload(file),
                            },
                            { label: t("Rename"), icon: Pencil, run: () => startInlineRename(file) },
                            { label: t("Delete"), icon: Trash2, danger: true, run: () => handleDelete(file) },
                          ]}
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : !openProject ? (
            <div>
              {adding && (
                <div className="seek-create">
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleCreate();
                    }}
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
              )}
              {visibleProjects.length === 0 ? (
                <WorkspaceState kind="empty" icon={FolderClosed}
                  title={t(projects.length ? "No results" : "No projects yet")}
                  description={projects.length ? undefined : t("Create a project to group chats and artifacts.")} />
              ) : (
                visibleProjects.map((p) => (
                  <div key={p.id} className="seek-project">
                    <span>
                      <FolderClosed />
                    </span>
                    {editingId === p.id ? (
                      <input
                        autoFocus
                        value={editName}
                        aria-label={t("Rename")}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => {
                          void onRenameProject(p.id, editName);
                          setEditingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                      />
                    ) : (
                      <button onClick={() => setOpenProjectId(p.id)}>
                        {p.name}
                        <small>
                          {new Date(p.updated_at).toLocaleDateString(localeFor(lang), {
                            day: "numeric",
                            month: "long",
                          })}
                        </small>
                      </button>
                    )}
                    <ActionMenu
                      actions={[
                        {
                          icon: Pencil,
                          label: t("Rename"),
                          run: () => {
                            setEditingId(p.id);
                            setEditName(p.name);
                          },
                        },
                        {
                          icon: Trash2,
                          danger: true,
                          label: t("Delete"),
                          run: () => {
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
                          },
                        },
                      ]}
                    />
                  </div>
                ))
              )}
            </div>
          ) : (
            <div>
              <div className="glass-card mb-4 rounded-xl border border-border/80 bg-surface/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {t("Project")}
                    </div>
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
                              onClick={() => {
                                void onAssignChat(c.id, openProject.id);
                              }}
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
                      <div
                        key={c.id}
                        className="glass-card group flex items-center gap-2 rounded-lg border border-border/70 bg-surface/40 px-3 py-2"
                      >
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
                          onClick={() => {
                            void onAssignChat(c.id, null);
                          }}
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
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("Artifacts")}
                </div>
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
                        <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                          {a.language}
                        </div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-brand" />
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-6 mb-2 flex items-center justify-between px-1">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("Plan files in project")}
                </div>
                <div className="text-[10px] text-muted-foreground/70">
                  {
                    allLibraryFiles.filter((f) => f.source === "flow" && f.projectId === openProject.id)
                      .length
                  }
                </div>
              </div>
              {allLibraryFiles.filter((f) => f.source === "flow" && f.projectId === openProject.id).length ===
              0 ? (
                <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-[12px] text-muted-foreground">
                  {t("Files from plans in this project will appear here.")}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {allLibraryFiles
                    .filter((f) => f.source === "flow" && f.projectId === openProject.id)
                    .map((file) => (
                      <button
                        key={file.id}
                        onClick={() =>
                          setPreviewFile({
                            name: file.name,
                            content: file.content || "",
                            source: file.chatTitle,
                          })
                        }
                        className="glass-card group flex items-center gap-3 rounded-lg border border-border/70 bg-surface/40 px-3 py-2.5 text-left transition-colors hover:border-brand/40 cursor-pointer"
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium">{file.name}</div>
                          <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                            {file.chatTitle}
                          </div>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-brand" />
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {!openProject && (
        <SearchField
          value={fileQuery}
          setValue={setFileQuery}
          label={t(files ? "Search files" : "Search projects")}
        />
      )}
    </>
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
      <div className="ig-page-actions mb-4">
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
        <WorkspaceState kind="empty" icon={Bookmark} title={t("Nothing saved yet")}
          description={t("Save a chat using the bookmark in the sidebar.")} />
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
                className="ig-remove-saved"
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
  admit,
  incomingDraft,
  clearIncomingDraft,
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
  onPublishApp,
}: {
  admit:(feature:string)=>boolean;
  incomingDraft: string;
  clearIncomingDraft: (value: string) => void;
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
  onPublishApp?: (html:string) => void;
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
  useEffect(() => {
    if (!incomingDraft) return;
    setPrompt(incomingDraft);
    clearIncomingDraft("");
  }, [incomingDraft, clearIncomingDraft]);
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
  const [previewPicking, setPreviewPicking] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewSelection, setPreviewSelection] = useState<EnginePreviewSelection | null>(null);
  const [previewEditPrompt, setPreviewEditPrompt] = useState("");
  const [previewEditBusy, setPreviewEditBusy] = useState(false);
  const resetPreviewSelection = () => {
    setPreviewPicking(false); setPreviewSelection(null); setPreviewEditPrompt("");
  };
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
  const activeEngineJobsRef = useRef<Map<string, { controller: AbortController; receipt: PromptReceipt | null; files: Record<string,string> }>>(new Map());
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

  const [chatMessages, setChatMessages] = useState<Array<{ id: string; role: "user" | "assistant"; content: string; filesUpdated?: string[]; limitCooldown?: LimitCooldownPayload; artifacts?: Artifact[]; tabTransitions?: TabRecommendation[] }>>(INITIAL_ENGINE_MESSAGES);

  const [files, setFiles] = useState<Record<string, string>>(INITIAL_ENGINE_FILES);
  useEffect(() => {
    setPreviewPicking(false); setPreviewSelection(null); setPreviewEditPrompt("");
    setPreviewReady(false);
  }, [files, activeChatId, cloudUid, engineTab]);
  useEffect(() => { setPreviewEditBusy(false); }, [activeChatId, cloudUid]);
  const engineCanonScope=JSON.stringify([cloudUid,usageUid,activeChatId,selectedProjectId]);
  const [engineCanon,setEngineCanon]=useState<{scope:string;request:string}|null>(null);
  useEffect(()=>{setEngineCanon(cur=>cur?.scope===engineCanonScope?cur:null);},[engineCanonScope]);
  // The legacy Engine file cache is keyed by chat ID alone, not by owner.
  // Never authorize Canon sources on its contents, timestamps or visible chat IDs.
  const [canonProject,setCanonProject]=useState<Awaited<ReturnType<typeof loadCloudEngineProject>>>(null);
  const [publishFilesScope, setPublishFilesScope] = useState<string|null>(null);
  const filesRef = useRef<Record<string, string>>(files);
  useEffect(() => {
    filesRef.current=files;
    if(activeChatId && publishFilesScope===activeChatId){
      const job=activeEngineJobsRef.current.get(activeChatId);
      if(job)job.files=files;
    }
  },[files,activeChatId,publishFilesScope]);

  const scheduleCloudEngineSave = (
    chatId: string,
    nextFiles: Record<string, string>,
    nextMessages: Array<{ id: string; role: "user" | "assistant"; content: string; filesUpdated?: string[]; limitCooldown?: LimitCooldownPayload; artifacts?: Artifact[]; tabTransitions?: TabRecommendation[] }>,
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
    setCanonProject(null);
    if (!activeChatId) {
      setHasStarted(false);
      setFiles(INITIAL_ENGINE_FILES);
      setPublishFilesScope(null);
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
          setPublishFilesScope(activeChatId);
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
    if(existingEngineJob){
      setFiles(existingEngineJob.files);setPublishFilesScope(activeChatId);
    }else if(!localParsed?.files||typeof localParsed.files!=="object"){
      setFiles(INITIAL_ENGINE_FILES);setPublishFilesScope(activeChatId);setActiveFile("src/App.tsx");setChatMessages(INITIAL_ENGINE_MESSAGES);setHasStarted(false);
    }

    let cancelled = false;
    let unsubCloudEngine: (() => void) | null = null;
    let latestLocalTime = localParsed?.updatedAt ? new Date(localParsed.updatedAt).getTime() : 0;

    const applyCloudEngineProject = (cloudProj: Awaited<ReturnType<typeof loadCloudEngineProject>>) => {
      if (cancelled || activeChatIdRef.current !== activeChatId) return;
      const authOwner=subscriptionFirebaseAuth.currentUser;
      const confirmed=cloudProj?.canonOwnerConfirmed===true && cloudProj.userId===cloudUid &&
        cloudProj.id===activeChatId && !!authOwner && authOwner.uid===cloudUid && !authOwner.isAnonymous;
      setCanonProject(confirmed ? cloudProj : null);
      if (!cloudProj || activeEngineJobsRef.current.has(activeChatId)) return;
      const cloudTime = cloudProj.updatedAt ? new Date(cloudProj.updatedAt).getTime() : 0;
      if (!latestLocalTime || cloudTime > latestLocalTime) {
        latestLocalTime = cloudTime || Date.now();
        if (cloudProj.files && Object.keys(cloudProj.files).length > 0) {
          setFiles(cloudProj.files);
          setPublishFilesScope(activeChatId);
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

  const canPublishEngine = Boolean(onPublishApp && activeChatId && publishFilesScope === activeChatId &&
    hasStarted && !isGenerating && ["index.html","src/App.tsx","src/App.jsx","App.tsx"].some(path =>
      typeof files[path] === "string" && files[path].trim() && files[path] !== INITIAL_ENGINE_FILES[path]));
  const publishEnginePreview = async () => {
    const id = activeChatId;
    if (!id || !canPublishEngine || !onPublishApp) return;
    try {
      // Use exactly the existing preview builder on the current project's
      // front-end sources only; never export the private project object,
      // chat messages, env files, backend configs or other projects.
      const sourceFiles = Object.fromEntries(Object.entries(files).filter(([path, value]) =>
        typeof value === "string" && /^(?:index\.html|App\.[jt]sx|styles?\.css|src\/[\w/.-]+\.(?:[jt]sx?|css)|[\w-]+\.(?:css|js))$/i.test(path) &&
        !/(?:^|\/)[\w.-]*(?:secret|credential|private|config|token|password)[\w.-]*(?:\/|\.|$)/i.test(path)));
      const {buildEnginePreviewHtml}=await import("@/lib/engine-preview");
      if (activeChatIdRef.current !== id || filesRef.current !== files) return;
      const html=buildEnginePreviewHtml(sourceFiles);
      // A filtered preview is not allowed to silently change the actual app.
      // Refuse the copy if the real preview depends on excluded files.
      if (html !== buildEnginePreviewHtml(files)) {
        toast.error(lang === "ru" ? "Приложение использует файлы, не подходящие для публичного Space. Подготовьте отдельную версию." : "This app uses files not suitable for public Space. Prepare a separate copy.");
        return;
      }
      onPublishApp(html);
    } catch {
      toast.error(lang === "ru" ? "Не удалось подготовить приложение для Space." : "Unable to prepare app for Space.");
    }
  };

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

  const generateWithAI = async (customPrompt?: string, visualSelection?: EnginePreviewSelection) => {
    const targetPrompt = (customPrompt ?? prompt).trim();
    if (!targetPrompt || isGenerating) return;
    if (visualSelection && (!activeChatId || publishFilesScope !== activeChatId)) return;
    const visualSources = visualSelection ? prepareEngineVisualEdit(files, visualSelection) : [];
    if (visualSelection && !visualSources.length) { toast.error(t("No editable source found for this element.")); return; }
    const displayPrompt = visualSelection ? t("Edit selected element") + " (" + visualSelection.selector + "): " + targetPrompt : targetPrompt;
    const localIntent=visualSelection ? null : localFeatureIntent(targetPrompt);
    if(localIntent && !admit(localIntent))return;
    if(localIntent==="canon"){setEngineCanon({scope:engineCanonScope,request:targetPrompt.slice(0,600)});setPrompt("");return;}
    if(localIntent==="twin"){toast.info(lang==="ru"?"Откройте Twin в чате или Kitsun и выберите CSV только в локальном инструменте.":"Open Twin in Chat or Kitsun, then select your CSV inside the local tool.");return;}
    if (!canUsePrompt("engine", usageUid)) {
      const resetAt = ensureScopeResetTimestamp("engine", usageUid);
      const userMsgId = `user-${Date.now()}`;
      const limitMsgId = `limit-${Date.now()}`;
      setHasStarted(true);
      setEngineTab("chat");
      setChatMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user" as const, content: displayPrompt },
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
    const newChatMsgs = [...chatMessages, { id: userMsgId, role: "user" as const, content: displayPrompt }];
    setChatMessages(newChatMsgs);
    if (!visualSelection) setPrompt("");
    else { resetPreviewSelection(); setPreviewEditBusy(true); }

    const currentChatId = activeChatId || `engine-${Date.now()}`;
    const requestFiles={...(activeChatId&&publishFilesScope!==activeChatId?INITIAL_ENGINE_FILES:files)};
    const engineJob={controller,receipt,files:requestFiles};
    if (!activeChatId) {
      onActiveChatChange?.(currentChatId);
      activeChatIdRef.current = currentChatId;
    }
    setFiles(requestFiles);setPublishFilesScope(currentChatId);activeEngineJobsRef.current.set(currentChatId, engineJob);
    onGeneratingChange?.(currentChatId, true);

    try {
      const systemInstruction = visualSelection ? ENGINE_VISUAL_EDIT_INSTRUCTION : `You are an expert AI Code Engine in IGseek. Your task is to generate a complete React app ready for Vercel.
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
Engine Studio automatically parses these blocks and writes files directly into the project workspace.
4. You also have direct access to the real Debian Linux agent runtime (debian_terminal, debian_files, debian_browser) AND the spawn_subagent tool. Use Debian tools to run shell commands, inspect/test scripts, manipulate workspace files, or verify web pages, and call spawn_subagent to delegate specialized subtasks (architecture, backend/frontend modules, QA verification, research) to autonomous subagents you create, then output the final project files in \`\`\`file:... blocks.`;

      const withQuickTimeout = <T,>(promise: PromiseLike<T>, ms: number, fallback: T): Promise<T> =>
        Promise.race([
          Promise.resolve(promise),
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
        ]);

      const fbToken = await withQuickTimeout(
        subscriptionFirebaseAuth.currentUser ? subscriptionFirebaseAuth.currentUser.getIdToken() : Promise.resolve(""),
        650,
        "",
      ).catch(() => "");
      const sessionRes = fbToken
        ? null
        : await withQuickTimeout(
            supabase.auth.getSession(),
            450,
            { data: { session: null }, error: null } as any,
          );
      const unifiedLibItems = collectLocalUnifiedLibrary({ userId: cloudUid || usageUid, chats, projects });
      const accessToken = fbToken || sessionRes?.data?.session?.access_token || "";

      const subProof = getStoredSubscriptionProof(cloudUid || usageUid);
      const githubImports = new Map<string,string>();
      const engineRequest: RequestInit = {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
        },
        body: JSON.stringify({
          messages: visualSelection ? [
            { role: "system", content: systemInstruction },
            { role: "user", content: visualEditRequest(targetPrompt, visualSelection, visualSources) },
          ] : [
            { role: "system", content: systemInstruction },
            ...recentTurns(newChatMsgs.filter((m) => !m.limitCooldown), true)
              .map((m) => ({ role: m.role, content: m.content })),
          ],
          reasoning,
          model,
          agent,
          workspace: "engine",
          libraryFiles: visualSelection || engineDocsQuery(targetPrompt)?[]:buildChatLibraryPayload(unifiedLibItems, {
            metadataOnly: !/(library|библиотек|файл|документ|отч[её]т|импорт|используй.*файл)/i.test(
              newChatMsgs[newChatMsgs.length - 1]?.content ?? "",
            ),
          }),
        }),
        signal: controller.signal,
      };
      // A visual edit only modifies this local project; it must never route through GitHub actions.
      const res = visualSelection ? await fetchChat(engineRequest)
        : await chatWithGitHub(engineRequest, {workspace:"engine",engineFiles:requestFiles, imports:githubImports});

      if (!res.ok) throw await readApiError(res);
      if (!res.body) throw new Error(t("Failed to get a response from the server. Please try again."));
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("text/event-stream")) {
        toast.error(t("Server did not return an event stream. Check /api/chat deployment."));
        throw new Error("Non-SSE response from /api/chat");
      }

      const streamingMsgId = `assistant-${Date.now()}`;
      let fullText = "";
      let reasoningText = "";
      let activeToolStatus = "";
      let engineActivities:ToolActivity[]=[];
      let lastLivePushAt = 0;
      const engineVectorArtifacts: Artifact[] = [];
      let engineRecommendation: TabRecommendation | null = null;

      const formatStreamingPreview = (rawText: string, rawReasoning: string, toolStatus: string) => {
        const cleaned = rawText
          .replace(/```engine-edit[^\n]*\n[\s\S]*?(?:```|$)/g, "")
          .replace(/```file:[^\n]*\n[\s\S]*?(?:```|$)/g, (block) => {
            const pathMatch = /^```file:([^\n]+)/.exec(block);
            const fname = pathMatch?.[1]?.trim() || "file";
            return block.endsWith("```") ? `\n✓ \`${fname}\`\n` : `\n⏳ \`${fname}\`…\n`;
          })
          .trim();
        const statusPrefix = toolStatus ? `⚙️ ${toolStatus}\n\n` : "";
        if (cleaned) return `${statusPrefix}${cleaned}`;
        if (toolStatus) return `⚙️ ${toolStatus}`;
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
        const previewContent = formatStreamingPreview(fullText, reasoningText, activeToolStatus);
        setChatMessages([
          ...newChatMsgs,
          {
            id: streamingMsgId,
            role: "assistant" as const,
            content: previewContent,
            ...(engineVectorArtifacts.length?{artifacts:[...engineVectorArtifacts]}:{}),
            ...(engineRecommendation?{tabTransitions:[engineRecommendation]}:{}),
          },
        ]);
      };

      pushStreamingBubble(true);

      const reader = res.body.getReader();
      const engineSse = new SseDecoder();
      let engineDone = false;
      let engineInterrupted = false;
      let streamDone = false;
      const ENGINE_STREAM_STALL_MS = 65_000;

      const collectedArtifacts: Array<{ title?: string; language?: string; content?: string }> = [];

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
        streamDone=done;
        for(const {event:currentEvent,data:raw} of engineSse.push(value,done)){
          {
            {
              if(currentEvent==="done"){engineDone=true;continue;}
              if(currentEvent==="tab_transition_event"){
                try {const card=readTabRecommendation(JSON.parse(raw),"engine"); if (!engineRecommendation && card) {engineRecommendation=card; pushStreamingBubble(true);}} catch { /* invalid frame */ }
                continue;
              }
              if(currentEvent==="stream_warning"){engineInterrupted=true;toast.warning(t("Response interrupted. Partial result preserved."));continue;}
              if (currentEvent === "delta") {
                try {
                  fullText += readTextDelta(raw);
                  pushStreamingBubble(false);
                } catch {}
              } else if (currentEvent === "reasoning") {
                try {
                  reasoningText += readTextDelta(raw);
                  pushStreamingBubble(false);
                } catch {}
              } else if (currentEvent === "tool_activity") {
                try {
                  engineActivities=applyActivityFrame(engineActivities,raw);
                  const running=[...engineActivities].reverse().find(item=>item.state==="running");
                  activeToolStatus=running?toolActivityTitle(running.tool,lang):"";
                  pushStreamingBubble(true);
                } catch {}
              } else if (currentEvent === "artifact") {
                try {
                  const art = readArtifactFrame(raw);
                  if (art?.language===VECTOR_ANIMATION_LANGUAGE) {
                    if(!engineVectorArtifacts.some(a=>a.id===art.id))engineVectorArtifacts.push(art);
                    pushStreamingBubble(true);
                  } else if (art) collectedArtifacts.push(art);
                } catch {}
              } else if (currentEvent === "error") {
                engineInterrupted=true;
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

      if(!engineDone||engineInterrupted) throw new Error(t("Response interrupted. Retry before applying files."));
      if (!fullText.trim() && collectedArtifacts.length === 0 && engineVectorArtifacts.length === 0 && !engineRecommendation) {
        throw new Error(t("Failed to get a response from the server. Please try again."));
      }

      controller.signal.throwIfAborted();
      const scopedEdit = visualSelection ? (() => {
        try { return applyEngineVisualEdit(fullText, requestFiles, engineJob.files, visualSources); }
        catch { throw new Error(t("Could not safely apply the selected edit. No files were changed.")); }
      })() : null;
      const parsedEngine = scopedEdit
        ? { filesMap: {}, updatedList: scopedEdit.updatedList, cleanChatText: scopedEdit.summary }
        : engineDocsQuery(targetPrompt) ? parseEngineFileBlocks(fullText,collectedArtifacts,"reference") : res.headers.has("x-igseek-github")
        ? { filesMap: Object.fromEntries(githubImports), updatedList: [...githubImports.keys()], cleanChatText: fullText }
        : parseEngineFileBlocks(fullText,collectedArtifacts,engineActivities.some(a=>a.tool==="engine_infer_json_type"||a.tool==="engine_check_contrast"||a.tool==="convert_units")?"explicit-files":"generate");
      const updatedFilesList = parsedEngine.updatedList;
      const newFilesMap = parsedEngine.filesMap;
      const nextFiles=scopedEdit?.files ?? {...engineJob.files,...newFilesMap};

      let cleanText = parsedEngine.cleanChatText;
      if (!cleanText) {
        cleanText = engineRecommendation && !updatedFilesList.length ? t("Recommended section:") : engineVectorArtifacts.length ? (lang==="ru"?"Интерактивная анимация создана.":"Interactive animation created.") : "✅ " + t("Code generated successfully! Updated files available in Files tab.");
      }

      const nextChatMsgs = [
        ...newChatMsgs,
        {
          id: streamingMsgId,
          role: "assistant" as const,
          content: cleanText,
          filesUpdated: updatedFilesList.length ? updatedFilesList : undefined,
          ...(engineVectorArtifacts.length?{artifacts:engineVectorArtifacts}:{}),
          ...(engineRecommendation?{tabTransitions:[engineRecommendation]}:{}),
        },
      ];

      const projectTitle = visualSelection
        ? (chats.find(c=>c.id===currentChatId)?.title || t("Engine project"))
        : targetPrompt.length > 35 ? targetPrompt.slice(0, 35) + "…" : targetPrompt;
      try {
        window.localStorage.setItem(
          `igseek:engine_proj_${currentChatId}`,
          JSON.stringify({ files: nextFiles, chatMessages: nextChatMsgs, title: projectTitle })
        );
      } catch {}

      onSaveEngineChat?.(
        currentChatId,
        projectTitle,
        displayPrompt,
        cleanText,
        nextFiles,
        nextChatMsgs,
        selectedProjectId
      );

      if (activeChatIdRef.current === currentChatId) {
        setFiles(nextFiles);
        setPublishFilesScope(currentChatId);
        setChatMessages(nextChatMsgs);
        if (visualSelection) toast.success(t("Selected edit applied. Preview updated."));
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
        const cleanErr = apiErrorMessage(err, t);
        const detail = cleanErr ? ` — ${cleanErr}` : "";
        if (visualSelection && activeChatIdRef.current === currentChatId) toast.error(cleanErr || t("Could not safely apply the selected edit. No files were changed."));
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
      if (visualSelection && activeChatIdRef.current===currentChatId) setPreviewEditBusy(false);
      if(activeEngineJobsRef.current.get(currentChatId)===engineJob){
        activeEngineJobsRef.current.delete(currentChatId);onGeneratingChange?.(currentChatId,false);
        if(activeEngineReceiptRef.current===receipt)activeEngineReceiptRef.current=null;
        if(activeChatIdRef.current===currentChatId){abortControllerRef.current=null;setIsGenerating(false);}
      }
    }
  };


  const renderProjectSelector = () => {
    const currentProj = projects.find((p) => p.id === selectedProjectId);
    return (
      <div className="relative inline-block text-left ig-engine-project-select">
        <button
          type="button"
          aria-expanded={projectMenuOpen}
          onClick={() => setProjectMenuOpen((v) => !v)}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
            currentProj
              ? "border-[var(--ig-ui-border-strong)] bg-[var(--ig-ui-selected)] text-[var(--ig-ui-text)]"
              : "border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          }`}
        >
          <Folder className="h-3.5 w-3.5 text-current shrink-0" />
          <span className="max-w-[140px] truncate">
            {currentProj ? currentProj.name : t("Add to project (Library)")}
          </span>
          <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
        </button>

        {projectMenuOpen && (
          <div data-tool-menu="project" className="absolute left-0 mt-2 w-64 rounded-2xl border border-zinc-200 dark:border-white/15 bg-white dark:bg-[#18181b] p-2.5 shadow-2xl z-50 text-zinc-900 dark:text-white backdrop-blur-xl">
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
                        ? "bg-[var(--ig-ui-selected)] font-semibold text-[var(--ig-ui-text)]"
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
                  className="rounded-xl ig-engine-primary bg-black dark:bg-[var(--brand)] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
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

  const buildTools=<EngineBuildTools key={engineCanonScope} canDraft={!prompt.trim() && !isGenerating} onDraft={value=>{
    if(prompt.trim()||isGenerating)return;setPrompt(value);if(hasStarted)setEngineTab("chat");requestAnimationFrame(()=>(hasStarted?engineActiveComposerRef:engineStartComposerRef).current?.focus());
  }}/>;
  if(engineCanon && engineCanon.scope===engineCanonScope) {
    // Bind only the loaded project listed for the current authenticated owner.
    // Unknown, loading and guest projects may still start with an explicitly pasted excerpt.
    const owned=!!cloudUid && subscriptionFirebaseAuth.currentUser?.uid===cloudUid &&
      !subscriptionFirebaseAuth.currentUser.isAnonymous && !!activeChatId &&
      canonProject?.id===activeChatId && canonProject.userId===cloudUid && canonProject.canonOwnerConfirmed===true;
    return <div className="min-h-0 flex-1 overflow-y-auto"><LocalFeaturePanel tool="canon" key={engineCanonScope}
      en={lang!=="ru"} owner={owned?cloudUid:null} scopeId={"engine/"+(activeChatId??"new")}
      sources={owned && canonProject?[...canonEngineSources(canonProject.files),...canonDialogueSources(canonProject.chatMessages.filter(m=>!!m && (m.role==="user"||m.role==="assistant") && !m.limitCooldown&&!m.filesUpdated?.length&&!m.artifacts?.length),lang!=="ru")].slice(0,12):undefined}
      initialRequest={engineCanon.request} onClose={()=>{setEngineCanon(null);requestAnimationFrame(()=>(hasStarted?engineActiveComposerRef:engineStartComposerRef).current?.focus({preventScroll:true}));}}/></div>;
  }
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
        <div className="ig-engine-start">
          <header className="ig-section-heading">
            <div>
              <h1>{t("What shall we build?")}</h1>
              <p>{t("Describe a component or an app to build.")}</p>
            </div>
            <div className="ig-page-actions">{buildTools}{renderProjectSelector()}</div>
          </header>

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
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void generateWithAI();
                  }
                }}
                rows={2}
                aria-label={t("Build something with IGseek…")}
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
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full ig-engine-primary bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 cursor-pointer"
                    title={t("Stop")}
                  >
                    <Square className="h-3 w-3" fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!prompt.trim()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full ig-engine-primary bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                    title={t("Send")}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
                </div>
              </div>
            </form>

            <div className="ig-task-grid mt-4">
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
        <div className="ig-engine-editor flex flex-col flex-1 h-full min-h-0 max-w-5xl mx-auto w-full gap-2 sm:gap-3 overflow-hidden pb-1">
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
              {buildTools}
            </div>

            <div className="flex items-center rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 p-1 text-xs font-medium">
              <button
                aria-pressed={engineTab === "chat"}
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
                aria-pressed={engineTab === "preview"}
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
                aria-pressed={engineTab === "files"}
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
              className="flex items-center gap-1.5 rounded-2xl ig-engine-primary bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 px-4 py-2 text-xs font-bold text-white transition-all shadow-md shadow-black/10 dark:shadow-[var(--brand-shadow)] active:scale-95 cursor-pointer"
            >
              <Rocket className="h-4 w-4" />
              <span>{t("Deploy")}</span>
            </button>
          </div>

          {engineTab === "chat" && (
            <div data-engine-view="chat" className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth flex flex-col gap-3 p-2 rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/50 dark:bg-zinc-900/40 shadow-inner">
                {chatMessages.map((msg,idx) => (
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
                      className={`${msg.artifacts?.length ? "w-full max-w-full" : "max-w-[85%]"} rounded-2xl px-4 py-3 text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
                        msg.role === "user"
                          ? "bg-black text-white dark:bg-zinc-800 dark:text-white"
                          : "bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      {msg.role === "assistant" ? <EngineMarkdown content={msg.id === "init" ? t(msg.content) : msg.content} /> : <div className="whitespace-pre-wrap">{msg.content}</div>}
                      {msg.role==="assistant" && msg.tabTransitions?.length ? <TabRecommendationCard value={msg.tabTransitions[0]} origin="engine" requestText={chatMessages[idx-1]?.role==="user"?chatMessages[idx-1].content:undefined}/> : null}
                      {!!msg.artifacts?.length && <div className="mt-3 min-w-0 w-full space-y-2">{msg.artifacts.map(a=><ArtifactCard key={a.id} artifact={a} t={t}/>)}</div>}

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
                              className="flex items-center gap-1 rounded-lg ig-engine-primary bg-black dark:bg-[var(--brand)] text-white px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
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
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void generateWithAI();
                    }
                  }}
                  rows={1}
                  aria-label={t("Describe project changes or improvements…")}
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
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ig-engine-primary bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white transition-all shadow-md active:scale-95 cursor-pointer"
                      >
                        <Square className="h-3 w-3" fill="currentColor" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!prompt.trim()}
                        title={t("Send")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ig-engine-primary bg-black dark:bg-[var(--brand)] hover:bg-zinc-800 dark:hover:brightness-110 text-white disabled:opacity-30 disabled:cursor-not-allowed active:scale-95 cursor-pointer"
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
            <div data-engine-view="preview" className="flex-1 min-h-0 flex flex-col rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-xl overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900/80 px-4 py-2.5 gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {t("Live Preview")}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button type="button" aria-pressed={previewPicking} disabled={!previewReady || isGenerating || !activeChatId || publishFilesScope !== activeChatId}
                    onClick={() => previewPicking ? resetPreviewSelection() : setPreviewPicking(true)}
                    className={`flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${previewPicking ? "bg-[var(--brand-soft)] text-[var(--brand)] border-[var(--brand-border)]" : "border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-200"}`}>
                    <MousePointer2 className="h-4 w-4" aria-hidden="true" />{t("Select element")}
                  </button>
                  <div className="flex rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/5 p-0.5 text-xs">
                    <button
                      aria-pressed={previewDevice === "desktop"}
                      onClick={() => setPreviewDevice("desktop")}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                        previewDevice === "desktop" ? "bg-black dark:bg-white text-white dark:text-black font-semibold" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      <span>{t("Desktop")}</span>
                    </button>
                    <button
                      aria-pressed={previewDevice === "mobile"}
                      onClick={() => setPreviewDevice("mobile")}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                        previewDevice === "mobile" ? "bg-black dark:bg-white text-white dark:text-black font-semibold" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>{t("Mobile")}</span>
                    </button>
                  </div>

                  {onPublishApp && <button type="button" data-space-publish="app" disabled={!canPublishEngine}
                    onClick={() => void publishEnginePreview()} aria-label={lang === "ru" ? "Опубликовать приложение в Space" : "Publish app to Space"}
                    className="flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-white/10 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed">
                    <Share2 className="h-3.5 w-3.5" /><span>Space</span>
                  </button>}
                  <button
                    onClick={() => setDeployModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl ig-engine-primary bg-black dark:bg-[var(--brand)] text-white px-3 py-1.5 text-xs font-semibold hover:bg-zinc-800 dark:hover:brightness-110 transition-colors cursor-pointer"
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    <span>{t("Deploy")}</span>
                  </button>
                </div>
              </div>

              {previewPicking && <div className="shrink-0 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-2.5 sm:px-4" data-engine-visual-editor>
                {!previewSelection ? <p role="status" className="text-xs text-muted-foreground">{t("Tap or click an element in the preview.")}</p> :
                  <form onSubmit={e=>{e.preventDefault(); if(previewEditPrompt.trim() && !isGenerating) void generateWithAI(previewEditPrompt,previewSelection);}} className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
                      <span className="font-semibold">{t("Selected element")}</span>
                      <code title={previewSelection.selector} className="max-w-full break-all rounded-lg bg-zinc-200 dark:bg-white/10 px-2 py-1">{previewSelection.selector}</code>
                      {previewSelection.text && <span className="min-w-0 text-muted-foreground truncate max-w-full">{previewSelection.text}</span>}
                    </div>
                    <div className="flex gap-2 items-end min-w-0">
                      <textarea aria-label={t("Describe the selected change")} placeholder={t("Describe the selected change")} value={previewEditPrompt} maxLength={1500}
                        onChange={e=>setPreviewEditPrompt(e.target.value)} rows={2}
                        className="flex-1 min-w-0 min-h-11 max-h-24 resize-y rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/30" />
                      <button type="submit" disabled={!previewEditPrompt.trim() || isGenerating} className="min-h-11 shrink-0 rounded-xl ig-engine-primary bg-black dark:bg-[var(--brand)] text-white px-3 text-xs font-semibold disabled:opacity-40">{t("Apply with AI")}</button>
                    </div>
                  </form>}
              </div>}
              {previewEditBusy && isGenerating && <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 text-xs border-b border-zinc-200 dark:border-white/10">
                <span role="status" className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t("Applying selected edit…")}</span>
                <button type="button" onClick={()=>{stopGenerating();setPreviewEditBusy(false);}} className="min-h-10 rounded-xl px-2 text-muted-foreground">{t("Stop")}</button>
              </div>}
              <div className="flex-1 min-h-0 flex items-start justify-center bg-zinc-900 p-2 md:p-4 overflow-y-auto">
                <div
                  className={`transition-all duration-300 ${
                    previewDevice === "mobile"
                      ? "w-[375px] max-w-full h-[667px] max-h-full rounded-3xl border-4 border-zinc-800 shadow-2xl overflow-hidden shrink-0 my-auto"
                      : "w-full h-full min-h-[400px] rounded-xl border border-zinc-800 shadow-xl overflow-hidden"
                  }`}
                >
                  <Suspense fallback={<div role="status" className="p-3 text-sm text-zinc-400">{t("Live preview")}…</div>}>
                    <EnginePreviewFrame files={files} title={t("Live preview")} picking={previewPicking}
                      onReady={()=>setPreviewReady(true)} onSelection={selection=>{setPreviewSelection(selection);setPreviewEditPrompt("");}}
                      onCancel={resetPreviewSelection} />
                  </Suspense>
                </div>
              </div>
            </div>
          )}

          {engineTab === "files" && (
            <div data-engine-view="files" className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-4 rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-xl overflow-y-auto md:overflow-hidden">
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
                      className="rounded-lg ig-engine-primary bg-black dark:bg-[var(--brand)] px-2 py-1 text-xs text-white cursor-pointer"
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
                        data-engine-file-active={isActive}
                        className={`flex items-center justify-between rounded-xl text-xs font-medium transition-colors ${
                          isActive
                            ? "bg-black dark:bg-[var(--brand-soft)] text-white dark:text-[var(--brand)] font-semibold"
                            : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-white/5"
                        }`}
                      >
                        <button type="button" onClick={() => setActiveFile(filename)}
                          aria-pressed={isActive} title={filename}
                          className="flex flex-1 items-center gap-2 truncate min-w-0 min-h-11 px-2.5 py-2 text-start">
                          <FileCode className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                          <span className="truncate">{filename}</span>
                        </button>

                        {isActive && Object.keys(files).length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFile(filename)}
                            className="grid min-h-11 min-w-11 place-items-center text-zinc-400 hover:text-[var(--brand)] transition-colors"
                            aria-label={t("Delete File") + ": " + filename}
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
                    aria-label={activeFile}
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



function DocsView({ onOpenLibrary }: { onOpenLibrary?: () => void }) {
  const t = useT();
  const inWebView = isEmbeddedWebView();
  const [showIPhoneSetup, setShowIPhoneSetup] = useState(false);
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

      <div className="ig-page-card mb-4 rounded-xl border border-border bg-surface p-4">
        <button
          type="button"
          data-testid="docs-install-iphone"
          aria-expanded={showIPhoneSetup}
          aria-controls="docs-iphone-setup"
          onClick={() => setShowIPhoneSetup(open => !open)}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-elevated px-3.5 text-sm font-semibold text-foreground hover:border-brand/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
        >
          <Smartphone aria-hidden="true" className="h-4 w-4 text-brand" />
          {t("Download on iPhone")}
        </button>
        <p className="mt-2 text-sm text-muted-foreground">{t("Add IGseek to your Home Screen, without downloading a file.")}</p>
        <ol id="docs-iphone-setup" hidden={!showIPhoneSetup} className="mt-3 list-decimal space-y-1.5 ps-5 text-sm">
          <li>{t("Open this IGseek website in Safari on your iPhone.")}</li>
          <li>{t("Tap Share, then Add to Home Screen.")}</li>
          <li>{t("Enable Open as Web App if shown, then tap Add.")}</li>
        </ol>
      </div>

      <div className="ig-doc-list">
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

      <div className="ig-page-card mt-6 rounded-xl border border-border bg-surface p-4">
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
      className="ig-registration-scroll fixed inset-0 z-50 flex items-start justify-center bg-black/80 p-4 backdrop-blur-xl"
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
        className="my-auto"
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
  onConfirm: (accent: AccentId, layout: NewChatLayout) => void | Promise<void>;
}) {
  const t = useT();
  const [layout, setLayout] = useState<NewChatLayout>("new");
  const [picked, setPicked] = useState<AccentId | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked || saving) return;
    setSaving(true);
    try {
      await onConfirm(picked, layout);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MemoryDialog.Root open>
    <MemoryDialog.Content asChild aria-describedby={undefined}>
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="ig-registration-scroll fixed inset-0 z-[80] flex items-start justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <motion.form
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        className="my-auto w-full max-w-md shrink-0 rounded-3xl border border-border bg-background/95 p-6 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)] shrink-0">
            <Palette className="h-5 w-5" />
          </div>
          <div>
            <MemoryDialog.Title className="text-base font-bold text-foreground">
              {t("Choose interface accent color")}
            </MemoryDialog.Title>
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
                aria-pressed={isSelected}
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

        <div className="mb-5">
          <LayoutPicker value={layout} onChange={setLayout} disabled={saving} />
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
    </MemoryDialog.Content>
    </MemoryDialog.Root>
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
  newChatSetting,
  onRequestConfirm,
}: {
  user: NonNullable<User>;
  isGuest?: boolean;
  usageUid?: string;
  initialTab?: "settings" | "personalization" | "subscription" | "account";
  subscription?: ClientSubscriptionState;
  getToken?: (forceRefresh?: boolean) => Promise<string>;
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
  newChatSetting: React.ReactNode;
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
  const [customAccentHex, setCustomAccentHex] = useState(() => getStoredCustomAccentHex());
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
      const res = await forceCloudSync(user.id, async () => {
        const token = await getToken?.(true);
        if (!token) throw new Error(t("Cloud sync failed"));
        const latest = await fetchSubscriptionStatus(token, user.id, { requireServer: true });
        if (subscriptionFirebaseAuth.currentUser?.uid === user.id) onSubscriptionChange?.(latest);
      });
      if (res.ok) {
        toast.success(t("Cloud sync complete"));
      } else {
        toast.error(lang === "ru" ? "Синхронизация не завершена. Проверьте подключение и повторите попытку." : t("Cloud sync failed"));
      }
    } finally {
      setManualSyncing(false);
    }
  };

  const initials = user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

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

  const handleAccountReset = () => {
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
    onRequestConfirm?.({
      title: t("Reset app data"),
      description: t("Reset all data and start fresh? This will clear local storage and sign out."),
      confirmLabel: t("Reset"),
      cancelLabel: t("Cancel"),
      variant: "warning",
      onConfirm: doReset,
    });
  };

  if (activeTab === "account") {
    const verifiedUser = subscriptionFirebaseAuth.currentUser;
    const verifiedPhoto = !isGuest && verifiedUser?.uid === user.id &&
      !verifiedUser.isAnonymous && verifiedUser.photoURL?.startsWith("https://")
      ? verifiedUser.photoURL : null;
    return (
      <AccountSettingsScreen
        key={user.id}
        user={user}
        isGuest={isGuest}
        canEditName={!isGuest && (!isFirebaseCloudAccount ||
          (verifiedUser?.uid === user.id && !verifiedUser.isAnonymous))}
        photoUrl={verifiedPhoto}
        subscription={subscription}
        isCloudAccount={isFirebaseCloudAccount}
        sync={cloudSync}
        syncing={manualSyncing}
        lang={lang}
        t={t}
        onClose={onClose}
        onSignOut={onSignOut}
        onLanguageChange={onLanguageChange}
        onChangeName={onUpdate ? async (name) => {
          if (isFirebaseCloudAccount && subscriptionFirebaseAuth.currentUser?.uid !== user.id) {
            throw new Error(t("Sign in"));
          }
          await onUpdate({ name });
        } : undefined}
        onSync={() => void handleManualCloudSync()}
        onOpenPlan={() => setActiveTab("subscription")}
        onOpenAppearance={() => setActiveTab("personalization")}
        onReset={handleAccountReset}
        onSignIn={onRequestAuth}
      />
    );
  }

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
        newChatSetting={newChatSetting}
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
        <div data-push-settings><PushNotificationSettingsSection /></div>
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
        role="dialog" aria-label={t("Settings")}
        className="ig-profile-panel glass-card relative w-full max-w-lg rounded-2xl border border-white/15 bg-surface/95 p-6 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] my-auto max-h-[90vh] flex flex-col"
      >
        <button
          onClick={onClose}
          className="glass-button absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground cursor-pointer z-10"
          aria-label={t("Close")}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 border-b border-border/70 pb-4 shrink-0 pr-8">
          <div className="relative h-10 w-10 shrink-0 rounded-full bg-brand flex items-center justify-center text-xs font-bold text-primary-foreground shadow-md">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate text-foreground">{user.name}</div>
            <div className="text-[11px] text-muted-foreground truncate">{user.email || t("Guest")}</div>
          </div>
        </div>

        <div className="flex items-center justify-center border-b border-border/70 py-3 shrink-0">
          <div className="ig-profile-modes">
            <button
              aria-pressed={activeTab === "settings"}
              onClick={() => setActiveTab("settings")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "settings" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("AI Model")}
            </button>
            <button
              aria-pressed={activeTab === "personalization"}
              onClick={() => setActiveTab("personalization")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "personalization" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Interface")}
            </button>
            <button
              aria-pressed={activeTab === "subscription"}
              onClick={() => setActiveTab("subscription")}
              className={`flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate ${
                activeTab === "subscription" ? "bg-foreground text-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Subscription")}
            </button>
            <button
              aria-pressed={false}
              onClick={() => setActiveTab("account")}
              className="flex-1 rounded-lg py-1.5 px-1 text-center font-medium transition-colors cursor-pointer truncate text-muted-foreground hover:text-foreground"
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

              <div data-push-settings><PushNotificationSettingsSection /></div>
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

              {newChatSetting}

              <AssistantAppearanceSetting ownerId={isGuest ? null : user.id} lang={lang} />

              <div className="rounded-2xl border border-border/80 bg-surface-elevated/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5 text-brand" />
                    <span className="text-xs font-semibold text-foreground">
                      {lang === "ru" ? "Акцентный цвет" : "Accent color"}
                    </span>
                  </div>
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-border shadow-sm"
                    style={{ background: "var(--brand)" }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {lang === "ru"
                    ? "Сама тема остаётся чисто белой или чёрной — меняется только акцентный цвет элементов и шейдера."
                    : "The base theme stays pure white or black — only UI accents and shader tint change."}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {ACCENT_PRESETS.map((preset) => {
                    const isSelected = accent === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAccent(preset.id);
                          applyAccent(preset.id, theme);
                        }}
                        className={`rounded-xl border px-2.5 py-2 flex items-center gap-2 text-left transition-all cursor-pointer ${
                          isSelected
                            ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground font-semibold ring-1 ring-[var(--brand-border)]"
                            : "border-border/70 bg-surface hover:bg-surface-elevated text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span
                          className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black/15 dark:border-white/25"
                          style={{ background: preset.swatch }}
                        >
                          {isSelected && <Check className="h-3 w-3 text-white drop-shadow" />}
                        </span>
                        <span className="text-[11px] truncate">{t(preset.name)}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                  <span className="text-[11px] font-medium text-foreground">
                    {lang === "ru" ? "Свой цвет акцента" : "Custom accent color"}
                  </span>
                  <div className="flex items-center gap-2">
                    <label
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium cursor-pointer transition-all ${
                        accent === "custom"
                          ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground ring-1 ring-[var(--brand-border)]"
                          : "border-border bg-surface hover:bg-surface-elevated text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                        style={{ backgroundColor: customAccentHex }}
                      />
                      <span className="font-mono uppercase text-[10px]">{customAccentHex}</span>
                      <input
                        type="color"
                        value={customAccentHex}
                        aria-label={lang === "ru" ? "Выбрать свой цвет акцента" : "Pick custom accent color"}
                        onChange={(e) => {
                          const nextHex = e.target.value;
                          setCustomAccentHex(nextHex);
                          applyCustomAccentHex(nextHex, theme);
                          setAccent("custom");
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>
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
          ) : null}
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
            className="rounded-xl bg-foreground text-background dark:bg-brand dark:text-primary-foreground hover:opacity-90 px-5 py-2 text-xs font-bold transition-all shadow-md cursor-pointer"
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
  const lang = useLang();
  const [supported] = useState(() => isPushNotificationSupported());
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() => getNotificationPermission());
  const [enabled, setEnabled] = useState<boolean>(() => isPushNotificationsEnabled());
  const [testing, setTesting] = useState(false);
  const [checkingMic, setCheckingMic] = useState(false);
  const [micStatus, setMicStatus] = useState("");
  const testMicrophone = async () => {
    setCheckingMic(true);
    try {
      const stream = await requestMicrophone();
      stream.getTracks().forEach(track => track.stop());
      setMicStatus(t("Microphone available. Test finished."));
    } catch (error) {
      setMicStatus(microphoneMessage(error, t));
    } finally {
      setCheckingMic(false);
    }
  };

  useEffect(() => {
    const sync = () => {
      setPermission(getNotificationPermission());
      setEnabled(isPushNotificationsEnabled());
    };
    window.addEventListener("igseek:notifications-pref-changed", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("igseek:notifications-pref-changed", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const handleToggle = async () => {
    if (!enabled || permission !== "granted") {
      if (supported && permission !== "granted") {
        const result = await requestPushNotificationPermission();
        setPermission(result);
        if (result !== "granted") {
          toast.info(t(result === "denied" ? "Notifications are blocked in browser settings." : "Permission needed"));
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
        if (res !== "granted") return;
      }
      const { delivered } = await triggerOrSchedulePushNotification({
        id: `test_${Date.now()}`,
        title: t("IGseek AI Push Ready"),
        body: t("This is a test notification from IGseek."),
        source: "general",
      });
      if (!delivered) toast.error(t("Notification delivery failed."));
    } finally {
      setTesting(false);
    }
  };

  const statusText = !supported
    ? t("In-app notifications only")
    : permission === "granted"
      ? enabled
        ? t(hasDeviceBridge() ? "Enabled on this phone" : "Active (Tasks, Calendar, Gmail & AI)")
        : t("Paused")
      : permission === "denied"
        ? t("Notifications blocked")
        : t("Permission needed");

  return (
    <div className="rounded-xl border border-border/80 bg-surface-elevated/40 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-sm font-medium text-foreground flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5 text-brand shrink-0" />
            <span>{t("AI Push Notifications")}</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t(hasDeviceBridge()
              ? "Android can show scheduled reminders after you close IGseek. Mail and calendar checks run while the app is open."
              : "Allow IGseek to send push alerts for Google Tasks, Calendar, Gmail, timers, and reminders.")}
          </p>
        </div>
        <Switch
          aria-label={t("AI Push Notifications")}
          disabled={!supported}
          checked={enabled && permission === "granted"}
          onCheckedChange={() => void handleToggle()}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
        <span className="text-xs text-muted-foreground">{statusText}</span>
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
              className="min-h-10 rounded-lg bg-foreground px-3 py-2 text-xs font-medium text-background cursor-pointer"
            >
              {t("Allow")}
            </button>
          )}
          <button
            type="button"
            disabled={testing || !supported || permission === "denied" || (permission === "granted" && !enabled)}
            onClick={() => void handleTest()}
            className="min-h-10 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-surface-elevated transition-colors disabled:opacity-50 cursor-pointer"
          >
            {testing ? t("Sending…") : t("Test push")}
          </button>
        </div>
      </div>
      {permission === "denied" && <p className="text-xs">{t("Notifications are blocked in browser settings.")}</p>}
      {!supported && <p className="text-xs">{t("Open IGseek in your browser or install the web app to enable notifications.")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
        <label className="flex w-full flex-wrap items-center justify-between gap-2 text-sm">
          {t("Voice recognition language")}
          <SpeechLanguage lang={lang} />
        </label>
        <span className="text-sm">{t("Microphone access")}</span>
        <button type="button" className="rounded-lg border px-3 py-2 text-xs" disabled={checkingMic} onClick={testMicrophone}>
          {checkingMic ? t("Waiting for microphone access…") : t("Check microphone")}
        </button>
        {micStatus && <p role="status" className="w-full text-xs">{micStatus}</p>}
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
  const [loadError, setLoadError] = useState(false);
  const [memoryReload, setMemoryReload] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftKind, setDraftKind] = useState<string>("other");
  const [draftAttachment, setDraftAttachment] = useState<MemoryAttachment | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const [query, setQuery] = useState("");
  const [opener] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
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
    setLoadError(false);
    try {
      const res = await fetch("/api/memory", {
        headers: { authorization: `Bearer ${token}` },
      });
      const j = await readApiJson<{ items: Memory[] }>(res);
      if (!Array.isArray(j.items)) throw new Error("Invalid memory response");
      setItems(j.items);
    } catch {
      setLoadError(true);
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
      setLoadError(false);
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
              setLoadError(false);
              setLoading(false);
            },
            () => {
              if (!cancelled && token) void loadFromApiFallback(token);
              else if (!cancelled) { setLoadError(true); setLoading(false); }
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
          setLoadError(true);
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
  }, [memoryReload]);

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
    <MemoryDialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <MemoryDialog.Portal>
    <motion.div
      className="ig-memory-frame fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-sm p-2 sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <MemoryDialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={event => {
        const target = opener?.isConnected && opener !== document.body ? opener :
          document.querySelector<HTMLElement>(".seek-head button");
        if (target) { event.preventDefault(); target.focus({preventScroll: true}); }
      }}>
      <motion.div
        className="ig-memory-panel relative flex h-[88vh] md:h-[84vh] w-full max-w-5xl flex-col md:flex-row overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
        initial={{ scale: 0.97, y: 10, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.97, y: 8, opacity: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`ig-memory-index flex w-full min-h-0 md:w-[340px] lg:w-[360px] md:shrink-0 flex-col border-r border-border/80 bg-surface/60 ${
            selectedId ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/80 bg-surface-elevated text-brand">
                <NotebookText className="h-4 w-4" />
              </div>
              <div>
                <MemoryDialog.Title className="text-sm font-semibold tracking-tight leading-none text-foreground">{t("Memory")}</MemoryDialog.Title>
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
                aria-label={t("Search memory")}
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
            ) : loadError ? (
              <WorkspaceState kind="error" title={t("Failed to load memory")} actionLabel={t("Try again")} onAction={() => setMemoryReload((n) => n + 1)} />
            ) : filtered.length === 0 ? (
              <div className="mx-1 rounded-xl border border-dashed border-border/80 p-6 text-center">
                <BookOpen className="mx-auto h-6 w-6 text-muted-foreground/60" />
                <div role="status" className="mt-2 text-xs font-semibold text-foreground">{t("No memories yet")}</div>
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
              <label htmlFor="ig-memory-category" className="text-xs text-muted-foreground font-medium">{t("Category")}</label>
              <select id="ig-memory-category"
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
                aria-label={t("Add a memory or text…")}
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
      </MemoryDialog.Content>
    </motion.div>
    </MemoryDialog.Portal>
    </MemoryDialog.Root>
  );
}
