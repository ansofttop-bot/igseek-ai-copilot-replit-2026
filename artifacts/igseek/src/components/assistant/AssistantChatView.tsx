import {admitTool,displayToolPlan} from "@/lib/tool-tier-ui";
import { hasDeviceBridge } from "@/lib/device";
import { explicitDialogueApp, makePhoneTaskContext, phoneContinuation, type PhoneTaskContext, phoneCapabilityAnswer, phoneCapabilityIntent, phoneIntent, phoneOnly, phonePrefix, routePhoneIntent } from "@/lib/phone-apps";
import { resolvePhoneAppIntent, runPhoneTurn } from "@/lib/phone-app-client";
import { actionBudgetText, type ActionBudget } from "@/lib/phone-action-budget";
import { FREEDOM_PROFILE, freedomReplyProfile } from "@/lib/model-choice";
import { TabRecommendationCard } from "@/components/workspace/TabRecommendationCard";
import { readTabRecommendation, type TabRecommendation } from "@/lib/tab-recommendation";
import { LocalFeaturePanel } from "@/components/workspace/LocalFeaturePanel";
import { localFeatureIntent, canonDialogueSources, type LocalFeature } from "@/lib/local-feature-intent";
import { compoundToolIntent } from "@/lib/compound-tool-turn";
import { WORKSPACE_FILE_EVENT } from "@/lib/workspace-file";
import { ZIP_FRAME_EVENT } from "@/lib/workspace-zip";
import { createWorkspaceFileReceiver } from "@/lib/workspace-file-client";
import { readWorkspaceZipFrame } from "@/lib/workspace-zip-client";
import { useAssistantFeedMotion } from "./useAssistantFeedMotion";
import { dismissChatKeyboard } from "@/lib/chat-composer-motion";
import { useAssistantDisplayName } from "./use-assistant-display-name";
import { useAssistantAppearance } from "./use-assistant-appearance";
import { readAssistantAppearance } from "@/lib/assistant-appearance";
import { assistantPresentationPayload } from "@/lib/assistant-presentation";
import { AssistantWelcome } from "./AssistantWelcome";
import { WebImageCard } from "@/components/workspace/WebImageCard";
import { readWebImageFrame, type WebImagePayload } from "@/lib/web-image-payload";
import { DeviceConnectorTool } from "@/components/device-connector/DeviceConnectorTool";
import { DialogBrowserResume, markDialogBrowser } from "./DialogBrowserResume";
import { AssistantBrowserPreview, type BrowserControlReply } from "./AssistantBrowserPreview";
import { AssistantMarkdown } from "@/components/workspace/AssistantMarkdown";
import { readBrowserPreview, type BrowserPreview } from "@/lib/browser-preview";
import { AssistantTaskRunner } from "./AssistantTaskRunner";
import { AssistantBrief } from "./AssistantBrief";
import { AssistantLivingConclusion } from "./AssistantLivingConclusion";
import { AssistantSenseCheck } from "./AssistantSenseCheck";
import { AssistantDecisionInbox } from "./AssistantDecisionInbox";
import { validDecisionSource } from "@/lib/decision-inbox";
import { AssistantLiveFormula } from "./AssistantLiveFormula";
import { validFormulaSource } from "@/lib/live-formula";
import { assistantActionIntent, readAssistantActionFrame, type AssistantConversationAction } from "@/lib/assistant-conversation-action";
import { addBriefToDraft } from "@/lib/assistant-brief";
import { transcriptKey, type AssistantThread } from "@/lib/assistant-threads";
import { AssistantThreadPicker } from "./AssistantThreadPicker";
import { useAssistantThreads } from "./useAssistantThreads";
import { saveAssistantTurn, watchAssistantHistory } from "@/lib/assistant-history";
import { AssistantSources } from "./AssistantSources";
import { ArtifactCard } from "@/components/workspace/ArtifactCard";
import { revealAssistantChoice } from "@/components/workspace/GuidedChoicesCard";
import type { CastCardContext } from "@/components/workspace/CastCard";
import { guidedGoal, isGuidedRequest } from "@/lib/guided-choices";
import { isGuidedHistoryText, requestGuidedRoot } from "@/lib/guided-client";
import { guidedSlot, registerGuidedRoot } from "@/lib/guided-tree";
import { toast } from "sonner";
import { castIntent } from "@/lib/cast-intent";
import { isCastText, CAST_LIMITS } from "@/lib/cast-contract";
import { readArtifactFrame, type Artifact } from "@/lib/artifact-payload";
import type { SourceDraft } from "@/lib/assistant-sources";
import { interactiveFeatureIntent } from "@/lib/interactive-feature-intent";
import { buildFeatureSource } from "@/lib/feature-source";
import { GitHubLookup } from "@/components/plugins/GitHubLookup";
import { chatWithGitHub } from "@/lib/github-agent";
import { backgroundRunning, cancelBackgroundChat, forgetBackgroundJob, watchBackgroundRecovery, saveBackgroundLocalResult, type BackgroundState } from "@/lib/background-chat-client";
import { getGitHubConnection } from "@/lib/plugins-store";
import { githubLookup } from "@/lib/github-read";
import { createPortal } from "react-dom";
import { useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bot,
  ChartNoAxesCombined,
  Calculator,
  ListChecks,
  NotebookPen,
  Play,
  Paperclip,
  Check,
  Code2,
  Copy,
  Film,
  Globe,
  Mail,
  ArrowDown,
  ArrowUpRight,
  RotateCcw,
  Settings,
  Smartphone,
  SquarePen,
  Terminal,
  Users,
  UsersRound,
} from "lucide-react";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useT } from "@/lib/i18n";
import { auth } from "@/lib/firebase";
import { firebaseClient as supabase } from "@/lib/firebase-service";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { requestsCalendarAccess } from "@/lib/calendar-access-intent";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import { handleNotificationFrame } from "@/lib/notifications";
import { buildCustomSkillsPromptForMessage } from "@/lib/custom-skills";
import { readTextDelta } from "@/lib/sse-decoder";
import { assistantContext, buildAssistantAnchoredContext, canAnchorAssistantTurn, readAssistantStream } from "@/lib/assistant-stream";
import { AssistantReferenceAction, AssistantReferencePanel } from "./AssistantReference";
import { plainReferenceText, REFERENCE_MAX_TURN } from "@/lib/assistant-reference";
import { apiErrorMessage, readApiError } from "@/lib/api-response";
import { applyActivityFrame, settleActivities, type ToolActivity } from "@/lib/tool-activity";
import { AssistantToolReceipt } from "./AssistantToolReceipt";
import "@/styles/assistant-composer.css";
import { Composer } from "@/components/workspace/WorkspaceShell";
import { type FoxActivityState } from "./AssistantFoxMascot";
import { foxOutcome, foxToolFrame } from "./assistant-avatar-state";
import { AssistantPanel, type AssistantPanelTab } from "./AssistantPanel";
import {
  AssistantWorkspaceCard,
  type WorkspaceActionCardData,
  type WorkspaceServiceKind,
} from "./AssistantWorkspaceCard";
import { AssistantSlideStudio } from "./AssistantSlideStudio";
import type { EffortLevel } from "@/components/apk/ApkModelAgentSheet";

type AssistantChatMessage = {
  id: string;
  backgroundStatus?:BackgroundState;
  backgroundDeadline?:string;
  backgroundSaveFailed?:boolean;
  backgroundLocalSaved?:boolean;
  browserPreview?:BrowserPreview;
  role: "user" | "assistant";
  content: string;
  activities?: ToolActivity[];
  workspaceCards?: WorkspaceActionCardData[];
  tabTransitions?: TabRecommendation[];
  webImages?: WebImagePayload[];
  artifacts?: Artifact[];
  sourceTurn?: boolean;
  phoneTurn?: boolean;
  phoneBudget?: ActionBudget;
  actionTurn?: true; // An isolated conversational handoff; neither payload nor turn is persisted.
  sourceNames?: string[];
  stopped?: boolean;
  pending?: boolean;
  error?: string;
  createdAt: string;
};

function detectWorkspaceSignInIntents(text: string): WorkspaceServiceKind[] {
  const kinds: WorkspaceServiceKind[] = [];
  if (/(почт[ауыеой]|письм[аоеу]|входящ|разобр\w*\s+почт|отсортир\w*\s+(почт|письм)|gmail|inbox|e-?mail)/i.test(text)) {
    kinds.push("gmail");
  }
  if (requestsCalendarAccess(text)) {
    kinds.push("calendar");
  }
  if (/(google\s+tasks|спис\w*\s+(дел|задач)|в\s+задач[аи]|добав\w*\s+задач|созда\w*\s+задач|отмет\w*\s+задач)/i.test(text)) {
    kinds.push("tasks");
  }
  if (/(github|гитхаб|репозитор|коммит|pull\s*request|\bpr\b|issue)/i.test(text)) {
    kinds.push("github");
  }
  return kinds;
}


const PRO_EFFORT_PRESETS: Array<{ id: EffortLevel; label: string }> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Med" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "Max" },
];

type AssistantChatProps = {
  devicePairCode?: string;
  clearDevicePairCode?: () => void;
  uid: string | null;
  isPro: boolean;
  isUltra?: boolean;
  isGuest: boolean;
  lang: string;
  model: string;
  ultraModel?: string;
  freedomSelected?: boolean;
  effort: EffortLevel;
  onOpenPro: () => void;
  controlsHost: HTMLElement | null;
  onFoxActivity: (activity: {state: FoxActivityState; detail: string}) => void;
  onCloseFoxMenu: () => void;
  onReturnToConversation: () => void;
  onRequireAuth: () => void;
  onOpenModel?: () => void;
  onSelectEffort?: (next: EffortLevel) => void;
  onOpenEngine?: () => void;
  remoteThreads: AssistantThread[];
};

// The /app route keys this container by UID; remount all request, card, voice,
// and composer state when the active conversation changes, too.
export function AssistantChatView(props: AssistantChatProps) {
  const history = useAssistantThreads(props.uid, props.remoteThreads);
  return <AssistantThreadView key={history.activeId} {...props} history={history} />;
}

function AssistantThreadView({
  devicePairCode = "", clearDevicePairCode,
  uid,
  isPro,
  isUltra = false,
  isGuest,
  lang,
  model,
  ultraModel = "",
  freedomSelected = false,
  effort,
  onOpenPro,
  controlsHost,
  onFoxActivity,
  onCloseFoxMenu,
  onReturnToConversation,
  onRequireAuth,
  onOpenModel,
  onSelectEffort,
  onOpenEngine,
  history,
}: AssistantChatProps & { history: ReturnType<typeof useAssistantThreads> }) {
  const threadId = history.activeId;
  const assistantAppearance = useAssistantAppearance(isGuest ? null : uid);
  const castContext: CastCardContext = {
    ...assistantPresentationPayload(assistantAppearance),
    useGuidedDraft:(draft:string)=>{
      if(isGuest || !uid || auth.currentUser?.uid!==uid || input.length || sources.length || reference ||
        actionRef.current || manualActiveRef.current || active.current || streaming || backgroundPending ||
        !inputRef.current || inputRef.current.value.length)return false;
      setInput(prev=>prev.length?prev:draft);return true;
    },
    ownerId: !isGuest && uid && auth.currentUser?.uid === uid && !auth.currentUser.isAnonymous ? uid : null,
    scopeId: threadId,
    isCurrentOwner:()=>!!uid && !isGuest && auth.currentUser?.uid===uid && !auth.currentUser?.isAnonymous,
    model: model === "chat" || model === "f1" ? model : "instinct",
    reasoningEffort: isPro ? effort : "low",
    freeBasic: !isPro&&!isUltra,
    ...(isUltra && ultraModel ? {ultraModel} : {}),
    workspace: "assistant",
    onRequireAuth,
    getToken: async () => {
      const current = auth.currentUser;
      if (isGuest || !uid || !current || current.uid !== uid || current.isAnonymous) return "";
      try {
        const token = await current.getIdToken();
        return auth.currentUser === current ? token : "";
      } catch { return ""; }
    },
  };
  const localKey = transcriptKey(uid, threadId);
  const isEn = lang === "en";
  const displayPlan=displayToolPlan(isGuest || !uid, isPro, isUltra);
  const requireTool=useCallback((feature:string)=>admitTool(displayPlan,feature,lang,notice=>{
    toast.info(notice);onOpenPro();
  }),[displayPlan,lang,onOpenPro]);
  const assistantDisplayName = useAssistantDisplayName(isGuest ? null : uid);
  const t = useT();
  const [workspaceTab, setWorkspaceTab] = useState<AssistantPanelTab | null>(null);
  const workspaceTrigger = useRef<HTMLButtonElement | null>(null);
  const senseTrigger = useRef<HTMLButtonElement | null>(null);
  const [senseScope, setSenseScope] = useState<string | null>(null);
  const routeScope = useRouterState({ select: state => state.location.href });
  const localToolScope=JSON.stringify([uid,isGuest,threadId,routeScope,displayPlan]);
  const [localLaunch,setLocalLaunch]=useState<{scope:string;tool:LocalFeature;request:string}|null>(null);
  const localTool=localLaunch?.scope===localToolScope?localLaunch:null;
  useEffect(()=>{setLocalLaunch(cur=>cur?.scope===localToolScope?cur:null);},[localToolScope]);
  const routeRef=useRef(routeScope);
  type InlineAction = { assistantId?:string; scope:string; owner:string; origin:"native"|"manual"; action:AssistantConversationAction };
  const [conversationAction,setConversationAction]=useState<InlineAction|null>(null);
  const actionRef=useRef<InlineAction|null>(null);
  const currentAction=conversationAction?.scope===routeScope&&conversationAction.owner===uid&&!isGuest?conversationAction:null;
  const decisionOpen=currentAction?.action.action==="decision-inbox";
  const formulaOpen=currentAction?.action.action==="live-formula";
  const senseOpen = senseScope === routeScope;
  useLayoutEffect(() => { if (senseScope !== null && senseScope !== routeScope) setSenseScope(null); }, [senseScope, routeScope]);
  useEffect(() => { if (!controlsHost || isGuest || !uid) setSenseScope(null); }, [controlsHost, isGuest, uid]);
  const openWorkspace = (next: AssistantPanelTab, trigger: HTMLButtonElement) => {
    if (isGuest) { onRequireAuth(); return; }
    workspaceTrigger.current = trigger;
    setWorkspaceTab(next);
  };
  const [messages, setMessages] = useState<AssistantChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(localKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((m): m is AssistantChatMessage =>
        !!m && typeof m.id === "string" && typeof m.content === "string" &&
        (m.role === "assistant" || m.role === "user"),
      ).map(m => m.pending ? { ...m, pending: false, stopped: !m.backgroundStatus, activities: settleActivities(m.activities, !m.backgroundStatus) } : m);
    } catch {
      return [];
    }
  });
  // Never send browser frames to the model, localStorage or remote history.
  const [browserPreviews, setBrowserPreviews] = useState<{ id: string; frame: BrowserPreview }[]>([]);
  const [sources, setSources] = useState<SourceDraft[]>([]);
  // One explicit reference, held only by this account/thread-keyed view.
  // Keep the text snapshot so a concurrent history update cannot change it.
  const [reference,setReference]=useState<{id:string;content:string}|null>(null);
  const referenceAvailable=reference===null||(
    messages.filter(m=>m.id===reference.id).length===1&&messages.some(m=>m.id===reference.id&&m.content===reference.content&&canAnchorAssistantTurn(m)));
  const [referenceReplyId,setReferenceReplyId]=useState<string|null>(null);
  const [input, setInput] = useState(() => {
    try { return localStorage.getItem(localKey + ":draft") || ""; } catch { return ""; }
  });
  const invalidReferencePrompt=Boolean(reference&&input.trim()&&(!plainReferenceText(input.trim())||input.trim().length>REFERENCE_MAX_TURN));
  const [transcriptNotSaved, setTranscriptNotSaved] = useState(false);
  const [draftNotSaved, setDraftNotSaved] = useState(false);
  useEffect(() => {
    try {
      if (input) localStorage.setItem(localKey + ":draft", input);
      else localStorage.removeItem(localKey + ":draft");
      setDraftNotSaved(false);
    } catch { setDraftNotSaved(true); }
  }, [input, localKey]);
  const [streaming, setStreaming] = useState(false);
  const backgroundPending=messages.find(m=>backgroundRunning(m.backgroundStatus,m.backgroundDeadline));
  useEffect(()=>{
    if(!backgroundPending?.backgroundDeadline)return;
    const timer=setTimeout(()=>setMessages(prev=>prev.map(m=>m.id===backgroundPending.id&&m.backgroundStatus==="running"?{...m,backgroundStatus:"failed",pending:false,error:isEn?"Background generation timed out.":"Не удалось завершить фоновую генерацию за отведённое время."}:m)),Math.max(100,Date.parse(backgroundPending.backgroundDeadline)-Date.now()+100));
    return ()=>clearTimeout(timer);
  },[backgroundPending?.id,backgroundPending?.backgroundDeadline,isEn]);
  const [manualActive, setManualActive] = useState(false);
  const manualActiveRef = useRef(false);
  const [foxState, setFoxState] = useState<FoxActivityState>("idle");
  // Hold a real terminal receipt briefly, then return to rest. A later
  // request/unmount cancels the previous hold; it cannot clear a newer result.
  useEffect(() => {
    if (foxState !== "success" && foxState !== "error") return;
    const timeout = window.setTimeout(() => setFoxState(current => current === foxState ? "idle" : current),
      foxState === "success" ? 2200 : 3000);
    return () => window.clearTimeout(timeout);
  }, [foxState]);
  const [foxDetail, setFoxDetail] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const resolvingPhone = useRef(false);
  // Only for the immediately preceding Android task in this mounted conversation.
  // Never write this reference to history, draft storage, Firebase or ordinary chat.
  const phoneMemo = useRef<{scope:string; replyId:string; task:PhoneTaskContext}|null>(null);
  const active = useRef<{ id: string; controller: AbortController; background?: boolean; actionScope?:string } | null>(null);
  useLayoutEffect(() => () => {
    const request = active.current;
    active.current = null;
    actionRef.current=null;
    request?.controller.abort();
  }, []);
  const { feedRef, awayFromLatest, follow, jumpToLatest, onFeedScroll } = useAssistantFeedMotion();
  const revealedGuidedTurn = useRef<string | null>(null);
  const arrivingTurns = useRef<{user:string; assistant:string} | null>(null);
  const floatHostRef = useRef<HTMLDivElement>(null);
  const hasTurns = messages.length > 0;
  useLayoutEffect(() => {
    const host = floatHostRef.current;
    const shell = host?.closest<HTMLElement>('.seek-shell[data-page="assistant"]');
    const header = shell?.querySelector<HTMLElement>(':scope > .seek-head');
    if (!host || !header || !hasTurns) return;
    const measure = () => {
      const px = Math.max(0, header.getBoundingClientRect().height);
      host.style.setProperty("--ig-fox-overlap", Math.ceil(px) + "px");
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(header);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); host.style.removeProperty("--ig-fox-overlap"); };
  }, [hasTurns]);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => watchAssistantHistory<AssistantChatMessage>(uid, threadId, merge => setMessages(merge)), [uid, threadId]);
  useEffect(()=>{
    if(!uid||isGuest)return;
    return watchBackgroundRecovery(uid,threadId,result=>{
      setMessages(prev=>{
        const current=prev.find(m=>m.id===result.meta.id);
        if(current&&current.backgroundStatus&&current.backgroundStatus!=="running"&&result.status==="running")return prev;
        if(current?.backgroundSaveFailed&&!result.localOnly&&result.status!=="complete")return prev;
        const recovered:AssistantChatMessage={...current,id:result.meta.id,role:"assistant",createdAt:result.meta.createdAt,
          content:result.content||current?.content||"",artifacts:result.artifacts??current?.artifacts,
          webImages:result.webImages??current?.webImages,browserPreview:result.browserPreview??current?.browserPreview,
          tabTransitions: result.tabTransitions?.map(v=>readTabRecommendation(v,"assistant")).filter((c):c is TabRecommendation=>!!c).slice(0,1) ?? current?.tabTransitions,
          backgroundStatus:result.status,backgroundDeadline:result.deadline,pending:false,stopped:result.status==="cancelled",
          backgroundSaveFailed:Boolean(result.localOnly),backgroundLocalSaved:Boolean(result.localOnly),
          error:undefined,
        };
        return [...prev.filter(m=>m.id!==recovered.id),recovered].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
      });
    },id=>active.current?.id===id);
  },[uid,threadId,isGuest]);

  useEffect(() => {
    try {
      window.localStorage.setItem(localKey, JSON.stringify(messages.filter(m => !m.sourceTurn).map(({browserPreview,...m})=>m)));
      setTranscriptNotSaved(false);
    } catch { setTranscriptNotSaved(true); }
  }, [messages, localKey]);

  // Only move the message pane, never the outer workspace. A reader who scrolls
  // back keeps their place even as more stream frames arrive.
  useLayoutEffect(() => {
    // Restored history opens at its true position without playing an entrance.
    const last = messages.at(-1);
    if (!last) return;
    const arriving = last.id === arrivingTurns.current?.assistant;
    if (arriving && last.artifacts?.some(a => a.kind === "guided_choices")) {
      const feed = feedRef.current;
      const turn = feed?.querySelector('[data-assistant-turn][data-guided-latest]');
      const anchor = turn?.querySelector<HTMLElement>('[data-guided-heading]');
      // Re-rendering a saved path, a late sync, or a reader scrolling away
      // must not replay the entrance. The explicit down button still works.
      if (anchor) {
        if (revealedGuidedTurn.current !== last.id) {
          revealedGuidedTurn.current = last.id;
          if (feed && document.activeElement !== inputRef.current) {
            follow(false); // settles to the end only if the reader still approves auto-follow
            if (feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 1) {
              revealAssistantChoice(anchor);
              onFeedScroll();
            }
          }
        }
        return;
      }
    }
    follow(arriving);
  }, [messages, streaming, browserPreviews, follow, onFeedScroll, feedRef]);

  const stopStreaming = useCallback(() => {
    const request = active.current;
    if (!request) {
      if(uid&&backgroundPending)void cancelBackgroundChat(uid,backgroundPending.id).then(ok=>{
        if(ok)setMessages(prev=>prev.map(m=>m.id===backgroundPending.id?{...m,backgroundStatus:"cancelled",pending:false,stopped:true}:m));
      });
      return;
    }
    if(uid&&request.background)void cancelBackgroundChat(uid,request.id);
    active.current = null;
    phoneMemo.current=null;
    request.controller.abort();
    setMessages(prev => prev.map(m => m.id === request.id
      ? { ...m, pending: false, stopped: true, backgroundStatus:request.background?"cancelled":m.backgroundStatus, activities: settleActivities(m.activities, true) } : m));
    setStreaming(false);
    setFoxState("idle");
    setFoxDetail("");
  }, [uid,backgroundPending?.id]);

  const clearConversationAction=useCallback((focus=false,notice?:string)=>{
    const slot=actionRef.current;actionRef.current=null;setConversationAction(null);
    if(slot?.assistantId)setMessages(prev=>prev.map(m=>m.id===slot.assistantId?{...m,content:notice??(isEn?"Tool session closed. Ask again to reopen it.":"Сеанс инструмента закрыт. Чтобы открыть его снова, попросите ассистента.")}:m));
    if(focus)requestAnimationFrame(()=>inputRef.current?.focus({preventScroll:true}));
  },[isEn]);
  useLayoutEffect(()=>{
    if(routeRef.current!==routeScope || isGuest || !uid)phoneMemo.current=null;
    routeRef.current=routeScope;
    if(actionRef.current&&(actionRef.current.scope!==routeScope||actionRef.current.owner!==uid||isGuest))clearConversationAction();
    const r=active.current;
    if(r?.actionScope&&(r.actionScope!==routeScope||isGuest||!uid))stopStreaming();
  },[routeScope,uid,isGuest,clearConversationAction,stopStreaming]);
  useEffect(()=>{
    const hide=()=>{phoneMemo.current=null;if(actionRef.current)clearConversationAction();if(active.current?.actionScope)stopStreaming();};
    window.addEventListener("pagehide",hide);return()=>window.removeEventListener("pagehide",hide);
  },[clearConversationAction,stopStreaming]);

  const browserControl = useCallback(async (values: Record<string,unknown>, keepalive = false): Promise<BrowserControlReply> => {
    if (!uid || isGuest) return {ok:false,code:"browser_auth_required"};
    let token = "";
    try {
      if(auth.currentUser?.uid === uid) token = await auth.currentUser.getIdToken();
      if(!token) {
        const {data} = await supabase.auth.getSession();
        if(data?.session?.user?.id===uid) token=data.session.access_token||"";
      }
    } catch {}
    if(!token) return {ok:false,code:"browser_auth_required"};
    const proof=getStoredSubscriptionProof(uid);
    const r=await fetch("/api/browser-control",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token,...(proof?{"x-igseek-sub-proof":proof}:{})},body:JSON.stringify({...values,threadId}),keepalive});
    const body=await r.json().catch(()=>({}));
    if(!r.ok||body.ok!==true) return {ok:false,code:body.code};
    const preview=readBrowserPreview(JSON.stringify(body.preview));
    if(preview)markDialogBrowser(uid,threadId,preview.status);
    return {ok:true,preview,controlId:body.controlId,frameId:body.frameId,reviewed:body.reviewed};
  },[uid,isGuest,threadId]);
  const manualChanged = useCallback((active:boolean) => {
    manualActiveRef.current=active;
    setManualActive(active);
    if(active) stopStreaming();
  },[stopStreaming]);
  const [githubRequest, setGithubRequest] = useState("");
  useEffect(() => setGithubRequest(""), [uid]);
  const openLocalTool=useCallback((tool:LocalFeature,request="")=>{
    if(!requireTool(tool))return;
    if(streaming || backgroundPending || active.current || actionRef.current || manualActiveRef.current)return;
    if(sources.length || reference){
      if(tool==="canon"){toast.info(isEn?"Remove attached sources and the reference first; select excerpts inside Canon.":"Сначала уберите источники и опору. Фрагменты выбираются внутри Canon.");return;}
      setSources([]);setReference(null);
      toast.info(isEn?"Choose the CSV again inside Twin. Previously uploaded library files remain there.":"Выберите CSV заново внутри Twin. Ранее загруженные в библиотеку файлы останутся там.");
    }
    dismissChatKeyboard(inputRef.current);
    setInput("");setLocalLaunch({scope:localToolScope,tool,request:tool==="canon"?request.slice(0,600):""});
  },[streaming,backgroundPending,sources.length,reference,isEn,localToolScope,requireTool]);
  const sendMessage = useCallback(
    async (overridePrompt?: string, retryId?: string) => {
      const text = (overridePrompt ?? input).trim();
      if (!text || streaming || backgroundPending || active.current || actionRef.current || manualActiveRef.current) return;
      if (resolvingPhone.current) return;
      const tail=messages.at(-1), memo=phoneMemo.current;
      const scope=JSON.stringify([uid,threadId,routeScope]);
      const prior= !retryId && !sources.length && !reference && hasDeviceBridge() && !isGuest && !!uid &&
        auth.currentUser?.uid===uid && tail?.role==="assistant" && tail.phoneTurn && !tail.stopped &&
        memo?.scope===scope && memo.replyId===tail.id ? memo.task : null;
      const followup=phoneContinuation(text,prior);
      const route=followup?.kind==="resume" ? {kind:"direct",goal:followup.goal} :
        retryId ? {kind:"none",goal:text} : routePhoneIntent(text);
      if(followup?.kind==="clarify" && prior){
        const reason=followup.reason;
        const content=reason==="status" ? (isEn?"App: "+prior.app+". Confirmed messages sent: "+prior.sent+"; replies observed: "+prior.replies+".":"Приложение: "+prior.app+". Подтверждённых отправок: "+prior.sent+", полученных ответов: "+prior.replies+".") :
          reason==="destination" ? (isEn?"Who should receive the message in "+prior.app+"? Use @username: message, or “chat name”: message.":"Кому написать в "+prior.app+"? Напиши, например: @имя: Привет или «Название чата»: Привет.") :
          reason==="quantity" ? (isEn?"Please state how many messages are still needed in "+prior.app+" as a number.":"Укажи новым запросом, сколько ещё реплик нужно в "+prior.app+", числом.") :
          reason==="length" ? (isEn?"The combined task is too long. Restate it for "+prior.app+" in up to 1,500 characters.":"Задача слишком длинная. Напиши одним сообщением, что сделать в "+prior.app+", до 1500 символов.") :
          reason==="finished" ? (isEn?"The requested exchange has already been completed. What new message should I send?":"Все запрошенные реплики уже отправлены, ответы получены. Какое новое сообщение написать?") :
          reason==="unverified" ? (isEn?"The prior send or its reply isn't confirmed. Check the last message before retrying so it isn't sent twice.":"Не удалось подтвердить предыдущую отправку или ответ. Проверь последнее сообщение, чтобы не отправить его дважды.") :
          (isEn?"What should I write in "+prior.app+"? Put the text in double quotes.":"Что именно написать в "+prior.app+"? Пришли текст в кавычках.");
        const replyId=crypto.randomUUID(), time=Date.now();
        setMessages(rows=>[...rows,{id:crypto.randomUUID(),role:"user",content:text,createdAt:new Date(time).toISOString(),sourceTurn:true,actionTurn:true,phoneTurn:true},{id:replyId,role:"assistant",content,createdAt:new Date(time+1).toISOString(),sourceTurn:true,actionTurn:true,phoneTurn:true}]);
        phoneMemo.current={scope,replyId,task:reason==="destination"||reason==="task"?{...prior,awaitingDetail:reason}:prior};
        dismissChatKeyboard(inputRef.current);setInput("");jumpToLatest();return;
      }
      let phone = route.kind==="direct";
      let phoneGoal = route.goal;
      if (!phone && route.kind==="lookup" && !retryId && !reference && !sources.length && hasDeviceBridge() && !phoneCapabilityIntent(text)) {
        const ownerAtResolution=auth.currentUser;
        resolvingPhone.current=true;
        try {
          if (await resolvePhoneAppIntent(phoneGoal)) { phone=true; phoneGoal=phonePrefix()+phoneGoal; }
        } finally { resolvingPhone.current=false; }
        if (routeRef.current!==routeScope || active.current || auth.currentUser!==ownerAtResolution) return;
      }
      const phoneInfo = !phone && !reference && !sources.length && phoneCapabilityIntent(text);
      if (phone && (reference || sources.length)) {
        toast.info(isEn ? "Send a phone request without files or a reference." : "Отправьте запрос к телефону без файлов и опоры.");
        return;
      }
      if (phone && hasDeviceBridge() && (isGuest || !uid || auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous)) {
        onRequireAuth();
        return;
      }
      const localIntent=phone || phoneInfo ? null : localFeatureIntent(text);
      if(localIntent){phoneMemo.current=null;if(!retryId)openLocalTool(localIntent,text);return;}
      if(localTool)return;
      if(reference && (!referenceAvailable || retryId || sources.length || invalidReferencePrompt)) return;
      if(retryId&&retryId===referenceReplyId)return;

      // Never reuse attachments on retry or run document turns through a plugin.
      const guided=!phone && !phoneInfo && isGuidedRequest(text);
      if(guided&&(reference||sources.length)){
        toast.info(isEn?"Start a decision rewind without sources or a reference.":"Для развилки отправьте цель без источников и опоры.");return;
      }
      if(guided&&guidedGoal(text)&&!castContext.ownerId){onRequireAuth();return;}
      const compoundTurn = !phone && !phoneInfo && !guided && !reference&&!sources.length&&Boolean(compoundToolIntent(text));
      const explicitCast = !phone && !phoneInfo && !guided && !compoundTurn&&!reference&&!sources.length&&isCastText(text,CAST_LIMITS.topic)&&castIntent(text)==="explicit";
      const featureIntent = phone||phoneInfo||guided||compoundTurn||reference||explicitCast ? null : interactiveFeatureIntent(text);
      const evidence = retryId ? [] : sources.map(({name, text}) => ({name, text}));
      const photos = retryId ? [] : sources.flatMap(({name,dataUrl}) => dataUrl ? [{name,dataUrl,type:"image/jpeg"}] : []);
      if(photos.length&&featureIntent!=="quiz")return;
      const sourceTurn = evidence.length > 0;
      // Only a fresh, explicit natural-language action, with no reference or files,
      // opts into the isolated selected-model native tool route. No background replay.
      const requestedAction=!phone&&!phoneInfo&&!guided&&!compoundTurn&&!retryId&&!explicitCast&&!reference&&!sourceTurn&&!featureIntent?assistantActionIntent(text):null;
      const paidFeature=guided?"guided":explicitCast?"cast":featureIntent==="audit"?"audit_document":
        requestedAction && requestedAction!=="live-formula"?"advanced_assistant":null;
      if(paidFeature && !requireTool(paidFeature))return;
      const actionOwner=requestedAction?auth.currentUser:null;
      if(requestedAction&&(isGuest||!uid||!actionOwner||actionOwner.isAnonymous||actionOwner.uid!==uid)){onRequireAuth();return;}
      if (!phone && !phoneInfo && !guided && !explicitCast && !requestedAction && !reference && !sourceTurn && !featureIntent && !getGitHubConnection() && githubLookup(text)) {
        if (isGuest || !uid) { onRequireAuth(); return; }
        if (!overridePrompt) dismissChatKeyboard(inputRef.current);
        setGithubRequest(text);
        setInput("");
        return;
      }

      // Capture the current appearance once for this turn (never transmit the
      // user-entered nickname or other custom instructions).
      let presentation: ReturnType<typeof assistantPresentationPayload> = {};
      try { presentation = assistantPresentationPayload(readAssistantAppearance(window.localStorage, isGuest ? null : uid)); } catch { /* classic fallback */ }
      const started = Date.now();
      const previousReply = retryId ? messages.at(-1) : undefined;
      const previousUser = retryId ? messages.at(-2) : undefined;
      if (retryId && (previousReply?.sourceTurn || previousUser?.sourceTurn || previousReply?.id !== retryId || previousReply.role !== "assistant" || previousUser?.role !== "user")) return;
      const userMsg: AssistantChatMessage = previousUser || {
        id: crypto.randomUUID(), role: "user", content: text, ...(sourceTurn ? {sourceTurn, sourceNames: evidence.map(d => d.name)} : {}), createdAt: new Date(started).toISOString(),
      };
      const turns=retryId ? messages.slice(0,-1) : [...messages,userMsg];
      const anchored=reference ? buildAssistantAnchoredContext(turns,[reference.id]) : undefined;
      const referencePin=anchored?.assistantContextPin;
      if(reference&&!referencePin)return;
      // Build the model context first, then use the existing per-turn
      // ephemeral flag. Neither half of a reference turn becomes ordinary
      // persisted history, a pin candidate, or an implicit connector retry.
      const featureEvidence=featureIntent==="quiz"?buildFeatureSource(text):null;
      const ephemeralTurn=phone||sourceTurn||Boolean(referencePin)||Boolean(requestedAction)||featureIntent==="editor"||featureIntent==="audit"||Boolean(featureEvidence&&(featureEvidence.sources.length||featureEvidence.videoLinks.length||featureEvidence.captionLinks.length));
      const visibleUserMsg=ephemeralTurn?{...userMsg,sourceTurn:true,...(requestedAction||phone?{actionTurn:true as const}:{}), ...(phone?{phoneTurn:true}:{})}:userMsg;
      const assistantId = previousReply?.id ?? crypto.randomUUID();
      phoneMemo.current=null;
      if (retryId) {
        if(uid)forgetBackgroundJob(uid,{id:retryId});
        setBrowserPreviews(prev => prev.filter(row => row.id !== retryId));
      }
      const placeholder: AssistantChatMessage = {
        id: assistantId, role: "assistant", content: "", ...(ephemeralTurn ? {sourceTurn:true} : {}), ...(requestedAction||phone?{actionTurn:true as const}:{}), ...(phone?{phoneTurn:true}:{}), activities: [], pending: true,
        createdAt: previousReply?.createdAt ?? new Date(started + 1).toISOString(),
      };
      const historyPayload = anchored?.messages ?? assistantContext(turns);
      const controller = new AbortController();
      active.current = { id: assistantId, controller, ...(requestedAction||(phone && hasDeviceBridge())?{actionScope:routeScope}:{}) };
      // Dismiss exactly once, synchronously, after all submission guards.
      // Later stream/background frames must never steal a newly focused draft.
      if (!overridePrompt) {
        dismissChatKeyboard(inputRef.current);
        revealedGuidedTurn.current = null;
        arrivingTurns.current = {user:userMsg.id, assistant:assistantId};
        jumpToLatest();
      }
      setMessages(prev => retryId ? prev.map(m => m.id === retryId ? placeholder : m) : [...prev, visibleUserMsg, placeholder]);
      if (sourceTurn) setSources([]);
      if (!ephemeralTurn && !retryId) { history.onPrompt(text); void saveAssistantTurn(uid, threadId, userMsg); }
      if (!overridePrompt) setInput("");
      setStreaming(true);
      setFoxState("thinking");
      setFoxDetail("");

      let fullText = "";
      let durableBackground=false,saveFailed=false;
      let latestPreview:BrowserPreview|undefined;

      try {
        if (phoneInfo) {
          const content = phoneCapabilityAnswer(isEn, hasDeviceBridge());
          void saveAssistantTurn(uid, threadId, { ...placeholder, content });
          setMessages(prev => prev.map(m => m.id === assistantId ? {...m, content, pending:false} : m));
          setFoxState("idle");
          setFoxDetail("");
          return;
        }
        if (phone) {
          const owner = auth.currentUser;
          const current = () => active.current?.controller === controller && routeRef.current === routeScope &&
            !!owner && owner.uid === uid && auth.currentUser === owner && !owner.isAnonymous;
          const task=followup?.kind==="resume"?followup.task:phoneGoal.replace(/^IGseek Action:\s*/iu,"");
          const carry=followup?.kind==="resume" && followup.inherited ? prior : null;
          const remember=(label:string)=>{
            if(!current())return;
            const candidate=makePhoneTaskContext(label,task);
            if(!candidate){phoneMemo.current=null;return;}
            const saved=phoneMemo.current;
            if(saved?.scope===scope && saved.replyId===assistantId && saved.task.app===candidate.app)return;
            phoneMemo.current={scope,replyId:assistantId,task:{...candidate,sent:carry?.sent??0,replies:carry?.replies??0}};
          };
          const expected=followup?.kind==="resume"?prior?.app:explicitDialogueApp(phoneGoal);
          if(expected)remember(expected);
          let externalPending=false;
          const content = await runPhoneTurn({
            goal: phoneGoal, en: isEn, signal: controller.signal, current, targetApp:remember,
            onNativeEnd:status=>{if(status==="cancelled"&&current())phoneMemo.current=null;},
            status: detail => {
              if (!current()) return;
              setFoxDetail(detail);
              setMessages(prev => prev.map(m => m.id === assistantId ? {...m, content:detail} : m));
            },
            budget: phoneBudget => {
              if (current()) setMessages(prev => prev.map(m => m.id === assistantId ? {...m, phoneBudget} : m));
            },
            dispatching:kind=>{
              const remembered=phoneMemo.current;
              if(current() && remembered?.scope===scope && remembered.replyId===assistantId){
                if(kind==="external")externalPending=true;
                remembered.task.uncertain=true;
              }
            },
            plan: async (screen, signal, trace, refresh) => {
              const receipt=screen.progress, remembered=phoneMemo.current;
              if(current() && receipt?.v===1 && remembered?.scope===scope && remembered.replyId===assistantId &&
                remembered.task.app===screen.app && Number.isInteger(receipt.sent) && Number.isInteger(receipt.replies)){
                remembered.task.sent=(carry?.sent??0)+receipt.sent;
                remembered.task.replies=(carry?.replies??0)+receipt.replies;
                // A displayed button is not a dispatch. Mark uncertainty on
                // dispatch and clear it only after the matching native receipt.
                remembered.task.uncertain=externalPending || receipt.awaiting==="echo" ||
                  receipt.awaiting==="reply" || receipt.sent>receipt.replies ||
                  (remembered.task.uncertain && receipt.awaiting==="draft");
                remembered.task.touched=Date.now();
              }
              const token = await owner!.getIdToken(refresh);
              signal.throwIfAborted();
              if (!current()) throw Error("Session changed");
              const proof = getStoredSubscriptionProof(uid!);
              return fetch("/api/chat?purpose=phone-apps", {
                method:"POST", cache:"no-store", credentials:"same-origin", redirect:"error", signal,
                headers:{"content-type":"application/json", authorization:"Bearer " + token,
                  ...(proof ? {"x-igseek-sub-proof":proof} : {})},
                body:JSON.stringify({workspace:"assistant", threadId, goal:phoneGoal, screen, ...(screen.progress?{trace}:{}),
                  model:model === "chat" || model === "f1" ? model : "instinct", effort:isPro ? effort : "low",
                  ...(isUltra && ultraModel ? {ultraModel} : {})}),
              });
            },
          });
          if (controller.signal.aborted || active.current?.controller !== controller) return;
          setMessages(prev => prev.map(m => m.id === assistantId ? {...m, content, pending:false} : m));
          setFoxState("idle");
          setFoxDetail("");
          return;
        }
        if(guided) {
          const {step,artifact,text:reply}=await requestGuidedRoot(castContext,text,controller.signal,isEn);
          if(active.current?.controller!==controller || controller.signal.aborted)return;
          const ready=!!(step && artifact && await registerGuidedRoot(guidedSlot(castContext,assistantId,artifact.id),step));
          if(active.current?.controller!==controller || controller.signal.aborted || castContext.isCurrentOwner?.()===false)return;
          const content=reply || (isEn?"Your fork is ready. Try a path below.":"Развилка готова. Откройте вариант ниже.");
          void saveAssistantTurn(uid,threadId,{...placeholder,content});
          setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,content,pending:false,...(ready?{artifacts:[artifact!]}:{})}:m));
          // A clarification is not a finished task; only a registered fork celebrates.
          setFoxState(ready ? "success" : step ? "error" : "idle");setFoxDetail("");return;
        }
        let token = "";
        if(requestedAction) {
          token=await actionOwner!.getIdToken();
          controller.signal.throwIfAborted();
          if(!token||auth.currentUser!==actionOwner||routeRef.current!==routeScope)throw new Error(isEn?"Sign in again before opening this tool.":"Войдите снова перед открытием инструмента.");
        } else if(referencePin) {
          // A reference is account- and thread-scoped. Prefer Firebase exactly
          // as ordinary Assistant requests do, but reject an identity change.
          const current=auth.currentUser;
          const expected=isGuest?null:uid;
          const changed=()=>new Error(isEn?"The account changed. Select the reference again.":"Аккаунт изменился. Выберите опору заново.");
          if(current) {
            if(current.uid!==expected)throw changed();
            token=await current.getIdToken();
            if(auth.currentUser?.uid!==expected)throw changed();
          } else {
            const {data}=await supabase.auth.getSession();
            const session=data?.session;
            if((session?.user?.id??null)!==expected||(auth.currentUser&&auth.currentUser.uid!==expected))throw changed();
            token=session?.access_token||"";
          }
          if(expected&&!token)throw new Error(isEn?"Could not confirm your session. Sign in again.":"Не удалось подтвердить сессию. Войдите снова.");
          controller.signal.throwIfAborted();
        } else if (sourceTurn) {
          // Recheck identity after async parsing/selection and token refresh;
          // never submit a document from one account under another session.
          const {data} = await supabase.auth.getSession();
          controller.signal.throwIfAborted();
          const session = data?.session;
          if ((session?.user?.id ?? null) !== (isGuest ? null : uid)) {
            throw new Error(isEn ? "The account changed. Select the sources again." : "Аккаунт изменился. Выберите источники заново.");
          }
          token = session?.access_token || "";
        } else {
          try { token = (await auth.currentUser?.getIdToken()) || ""; } catch {}
          controller.signal.throwIfAborted();
          if (!token) {
            try {
              const { data } = await supabase.auth.getSession();
              token = data?.session?.access_token || "";
            } catch {}
          }
        }
        controller.signal.throwIfAborted();
        const subProof = getStoredSubscriptionProof(uid || "guest");
        const googleToken = sourceTurn||referencePin||requestedAction||featureIntent||explicitCast ? null : getWorkspaceAccessToken();

        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const now = new Date();

        const init: RequestInit = {
          method: "POST",
          ...(requestedAction?{cache:"no-store",credentials:"same-origin",redirect:"error"}:{} ) as RequestInit,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
            ...(googleToken ? { "x-google-access-token": googleToken } : {}),
          },
          body: JSON.stringify(requestedAction?{
            ...presentation,
            messages:[{role:"user",content:text}],model:model==="chat"||model==="f1"?model:"instinct",
            ...(isUltra&&ultraModel?{ultraModel}:{}),reasoningEffort:isPro?effort:"low",agent:"universal",workspace:"assistant",browserThreadId:threadId,
            assistantConversationAction:requestedAction,
            ...(!isPro&&!isUltra&&!subProof&&!ultraModel?{freeBasic:true}:{}),
          } : explicitCast ? {
            messages:[{role:"user",content:text}], model:model==="chat"||model==="f1"?model:"instinct",
            ...(isUltra&&ultraModel?{ultraModel}:{}), reasoningEffort:isPro?effort:"low",
            agent:"universal", workspace:"assistant",
          } : referencePin ? {
            ...presentation,
            messages: historyPayload,
            assistantContextPin:referencePin,
            model:model==="chat"||model==="f1"?model:"instinct",
            ...(isUltra&&ultraModel?{ultraModel}:{}),
            reasoningEffort:isPro?effort:"low",
            agent:"universal",
            workspace:"assistant",
          } : {
            ...presentation,
            ...freedomReplyProfile(freedomSelected),
            messages: sourceTurn||featureIntent||explicitCast ? [{ role:"user", content:text }] : historyPayload,
            ...(sourceTurn ? { assistantSources: evidence } : {}),
            ...(photos.length ? { userAttachments: photos } : {}),
            model: model === "chat" || model === "f1" ? model : "instinct",
            ...(isUltra && ultraModel ? { ultraModel } : {}),
            reasoningEffort: isPro ? effort : "low",
            agent: "universal",
            workspace: "assistant",
            assistantDevice: hasDeviceBridge() ? "android" : "web",
            ...(!sourceTurn&&!featureIntent&&!explicitCast ? {browserThreadId: threadId} : {}),
            gmailConnected: Boolean(googleToken),
            clientTimezone: tz,
            clientTzOffsetMinutes: now.getTimezoneOffset(),
            clientTimeIso: now.toISOString(),
            clientLocalTime: now.toLocaleString(isEn ? "en-US" : "ru-RU"),
          }),
          signal: controller.signal,
        };
        const backgroundEligible=!compoundTurn&&!explicitCast&&!requestedAction&&!referencePin&&!sourceTurn&&!featureIntent&&!retryId&&!isGuest&&uid&&token&&
          !/\b(?:video|zip|download|image)\b|(?:видео|архив|скачай|картинк|фотограф|изображени)/i.test(text);
        // The dedicated path cannot fall back to normal tool/connector/background
        // routing, even if a browser is still talking to an older server.
        if(referencePin) {
          controller.signal.throwIfAborted();
          setReference(null);
          setReferenceReplyId(assistantId);
        }
        const res = referencePin ? await fetch("/api/assistant-reference",init) : sourceTurn||requestedAction||featureIntent||explicitCast ? await fetch("/api/chat", init) : await chatWithGitHub(init, {workspace:"assistant",
          ...(backgroundEligible&&uid?{backgroundJob:{owner:uid,id:assistantId,chatId:threadId,createdAt:placeholder.createdAt,position:Date.parse(placeholder.createdAt),onDispatch:()=>{if(active.current?.controller===controller)active.current.background=true;},onRejected:()=>{if(active.current?.controller===controller)active.current.background=false;}}}:{})});
        durableBackground=!ephemeralTurn&&res.headers.get("x-igseek-background")==="1";
        if(!ephemeralTurn&&res.headers.get("x-igseek-background-unavailable")==="1")setFoxDetail(isEn?"Background storage unavailable; keep the app open.":"Фоновое сохранение недоступно; оставь приложение открытым.");
        if(active.current?.controller===controller&&durableBackground){
          active.current.background=true;
          setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,backgroundStatus:"running",backgroundDeadline:new Date(Date.now()+240000).toISOString()}:m));
        }

        controller.signal.throwIfAborted();
        if (!res.ok) throw new Error(referencePin&&res.status===404
          ? (isEn?"Reply reference is unavailable. Select it again later or send an ordinary request.":"Опора ответа недоступна. Выберите её заново позже или отправьте обычный запрос.")
          : apiErrorMessage(await readApiError(res), t));
        let previewStatus: BrowserPreview["status"] | undefined;
        let artifacts: Artifact[] = [];
        const receiveWorkspaceFile=createWorkspaceFileReceiver(castContext.ownerId);
        let activities: ToolActivity[] = [];
        let workspaceCards: WorkspaceActionCardData[] = [];
        let recommendation:TabRecommendation | null=null;
        let webImages: WebImagePayload[] = [];
        let proposedAction:AssistantConversationAction|null=null;
        let invalidAction=false;

        const pushWorkspaceCard = (card: WorkspaceActionCardData) => {
          if (workspaceCards.some((c) => c.id === card.id)) return;
          workspaceCards = [...workspaceCards, card];
          // A proposal card is not evidence that an external action is running.
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, workspaceCards } : m)),
          );
        };

        await readAssistantStream(res, controller.signal, isEn, ({ event, data }) => {
          if(requestedAction){
            // No model narration, browser actions or other frames can substitute
            // for the validated native handoff. Require exactly one matching receipt.
            if(event==="assistant_action"){
              const parsed=readAssistantActionFrame(data,text);
              if(!parsed||parsed.action!==requestedAction||proposedAction||active.current?.controller!==controller)invalidAction=true;
              else proposedAction=parsed;
            }
            return;
          }
          if (event === "tab_transition_event" && !recommendation && (!ephemeralTurn || featureIntent==="microtool") && (!featureIntent || featureIntent==="microtool") && active.current?.controller===controller) {
            try {const card=readTabRecommendation(JSON.parse(data),"assistant");
              if(card && (!featureIntent || card.targetTab==="engine")) { recommendation=card; setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,tabTransitions:[card]}:m)); }
            } catch { /* untrusted frame */ }
            return;
          }
          if(featureIntent && event!=="delta") {
            // Only a matching, validated feature artifact may enter this isolated
            // turn. Hold the card until the stream completes successfully.
            if(event==="artifact" && !artifacts.length && active.current?.controller===controller) {
              const artifact=readArtifactFrame(data);
              const expected={quiz:"igseek_quiz",editor:"igseek_document",audit:"igseek_audit",microtool:"igseek_microtool"}[featureIntent];
              if(artifact?.language===expected)artifacts=[artifact];
            }else if(event==="tool_activity" && active.current?.controller===controller){
              try{
                const {id,tool,state}=JSON.parse(data);
                const expected={quiz:"create_learning_quiz",editor:"edit_document",audit:"audit_document",microtool:"create_microtool"}[featureIntent];
                if(tool===expected&&(state!=="complete"||artifacts.length)){
                  const updated=applyActivityFrame(activities,JSON.stringify({id,tool,state}));
                  if(updated!==activities){
                    activities=updated;
                    const next=foxToolFrame(activities);
                    setFoxState(next.state);setFoxDetail(next.detail);
                    setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,activities}:m));
                  }
                }
              }catch{/* no activity from malformed or unrelated frames */}
            }
            return;
          }
          if (ephemeralTurn && event !== "delta") return;
          if (event === "background_save_failed") {
            saveFailed=true;
            setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,backgroundSaveFailed:true}:m));
          } else if (event === "delta") {
            const chunk = readTextDelta(data);
            if (chunk) {
              fullText += chunk;
              const next=foxToolFrame(activities,true);
              setFoxState(next.state);
              setFoxDetail(next.detail);
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: fullText } : m)),
              );
            }
          } else if (event === "tool_activity") {
            const updated = applyActivityFrame(activities, data);
            if (updated === activities) return;
            activities = updated;
            // Keep a tool pose only while a validated receipt is running.
            const next = foxToolFrame(activities);
            setFoxState(next.state);
            setFoxDetail(next.detail);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, activities } : m)),
            );
          } else if (event === "browser_preview") {
            if (active.current?.controller !== controller) return;
            const frame = readBrowserPreview(data);
            if (!frame) return;
            previewStatus = frame.status;
            latestPreview=frame;
            if(!isGuest)markDialogBrowser(uid,threadId,frame.status);
            setBrowserPreviews(prev => [...prev.filter(row => row.id !== assistantId).slice(-3), { id: assistantId, frame }]);
          } else if (event === "web_image") {
            const card = readWebImageFrame(data);
            if (card && webImages.length < 8 && !webImages.some(item => item.id === card.id)) {
              webImages = [...webImages, card];
              setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, webImages } : m));
            }
          } else if (event === WORKSPACE_FILE_EVENT || event === ZIP_FRAME_EVENT) {
            if (active.current?.controller!==controller || !uid || auth.currentUser?.uid!==uid || auth.currentUser.isAnonymous || isGuest) return;
            const artifact=event===WORKSPACE_FILE_EVENT ? receiveWorkspaceFile(data) : readWorkspaceZipFrame(data,uid);
            if(!artifact || artifacts.some(a=>a.id===artifact.id) || artifacts.length>=16)return;
            artifacts=[...artifacts,artifact];
            setMessages(prev=>prev.map(m=>m.id===assistantId?{...m,artifacts}:m));
          } else if (event === "artifact") {
            const artifact = readArtifactFrame(data);
            if (!artifact || artifacts.some(a => a.id === artifact.id) || artifacts.length >= 16) return;
            artifacts = [...artifacts, artifact];
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, artifacts } : m));
          } else if (event === "gmail_event") {
            try {
              const payload = JSON.parse(data);
              pushWorkspaceCard({
                id: String(payload.id || `gmail_${Date.now()}`),
                kind: "gmail",
                action: String(payload.action || "list"),
                to: payload.to,
                subject: payload.subject,
                body: payload.body,
                query: payload.query,
                messageId: payload.messageId,
                attachments: payload.attachments,
              });
            } catch {}
          } else if (event === "calendar_event") {
            try {
              const payload = JSON.parse(data);
              pushWorkspaceCard({
                id: String(payload.id || `cal_${Date.now()}`),
                kind: "calendar",
                action: typeof payload.action === "string" ? payload.action : "",
                summary: payload.summary,
                description: payload.description,
                location: payload.location,
                startTime: payload.startTime || payload.start?.dateTime,
                endTime: payload.endTime || payload.end?.dateTime,
                eventId: payload.eventId,
                query: payload.query,
                reminderMinutes: payload.reminderMinutes,
              });
            } catch {}
          } else if (event === "task_event") {
            try {
              const payload = JSON.parse(data);
              pushWorkspaceCard({
                id: String(payload.id || `task_${Date.now()}`),
                kind: "tasks",
                action: typeof payload.action === "string" ? payload.action : "",
                title: payload.title,
                description: payload.notes,
                due: payload.due,
                taskId: payload.taskId,
                taskListId: payload.taskListId,
              });
            } catch {}
          } else if (event === "notification_event" || event === "notification") {
            handleNotificationFrame(event, data);
          }
        });
        controller.signal.throwIfAborted();
        if(requestedAction){
          if(!proposedAction||invalidAction||active.current?.controller!==controller||auth.currentUser!==actionOwner||routeRef.current!==routeScope||!uid)
            throw new Error(isEn?"The Assistant did not return a valid tool action. Ask again or revise the request.":"Ассистент не вернул подтверждённое действие инструмента. Уточните запрос или попробуйте снова.");
          const slot:InlineAction={assistantId,scope:routeScope,owner:uid,origin:"native",action:proposedAction};
          // Only a terminal successful SSE stream may reveal the local session.
          // This object is never placed in the transcript or model context.
          actionRef.current=slot;setConversationAction(slot);
          fullText=isEn?"The tool is ready below. Review it before continuing. This tool session isn't saved in your chat history.":"Инструмент готов ниже. Проверьте данные перед продолжением. Сеанс инструмента не сохраняется в истории диалога.";
        }

        if (!ephemeralTurn && !featureIntent && !explicitCast) {
          for (const kind of detectWorkspaceSignInIntents(text)) {
            if (kind === "github" ? getGitHubConnection() : getWorkspaceAccessToken()) continue;
            if (!workspaceCards.some((c) => c.kind === kind)) {
              workspaceCards = [
                ...workspaceCards,
                {
                  id: `auth_${kind}_${Date.now()}`,
                  kind,
                  action: "list",
                  authPromptOnly: true,
                },
              ];
            }
          }
        }

        if (active.current?.controller !== controller) return;
        if (!fullText.trim() && !recommendation && !workspaceCards.length && !webImages.length && !artifacts.length && !previewStatus) {
          throw new Error(isEn ? "The Assistant returned no reply." : "Ассистент не вернул ответ.");
        }
        const browserSummary = {
          ready: isEn ? "Browser page updated." : "Страница браузера обновлена.",
          unavailable: isEn ? "Browser unavailable." : "Браузер недоступен.",
          error: isEn ? "Browser action failed." : "Не удалось выполнить действие в браузере.",
          expired: isEn ? "The browser session expired." : "Время сеанса браузера истекло.",
          closed: isEn ? "Browser session closed." : "Сеанс браузера закрыт.",
        };
        const reply = fullText.trim() || (previewStatus ? browserSummary[previewStatus]
          : isEn ? "Review the card below." : "Проверьте карточку ниже.");
        activities = settleActivities(activities, false) ?? activities;
        const savedLocally=Boolean(saveFailed&&uid&&saveBackgroundLocalResult({owner:uid,id:assistantId,chatId:threadId,createdAt:placeholder.createdAt,position:Date.parse(placeholder.createdAt)},
          {content:reply,artifacts,web_images:webImages,background_preview:latestPreview?{...latestPreview,url:latestPreview.origin}:undefined},"complete"));
        if (!ephemeralTurn&&!durableBackground) void saveAssistantTurn(uid, threadId, { ...placeholder, content: reply });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: reply,
                  pending: false,
                  backgroundStatus:durableBackground?"complete":m.backgroundStatus,
                  backgroundSaveFailed:saveFailed,backgroundLocalSaved:savedLocally,
                  activities,
                  workspaceCards: workspaceCards.length ? workspaceCards : undefined,
                  ...(featureIntent ? {artifacts:artifacts.length?artifacts:undefined} : {}),
                }
              : m,
          ),
        );
        setFoxState(foxOutcome(activities,previewStatus));
        setFoxDetail("");
      } catch (err: unknown) {
        if (active.current?.controller !== controller) return;
        const aborted = controller.signal.aborted;
        const message = err instanceof TypeError ? apiErrorMessage(err, t)
          : err instanceof Error ? err.message : (isEn ? "Assistant error" : "Ошибка ассистента");
        // A partial answer is visible locally but is never synced as a finished reply.
        setMessages(prev => prev.map(m => m.id === assistantId ? {
          ...m, content: fullText, pending: false, stopped: aborted && !durableBackground,
          error: aborted || durableBackground ? undefined : message, activities: settleActivities(m.activities, aborted),
        } : m));
        setFoxState(aborted ? "idle" : "error");
        setFoxDetail("");
      } finally {
        if (active.current?.controller === controller) {
          active.current = null;
          setStreaming(false);
        }
      }
    },
    [requireTool,openLocalTool,localTool,input, sources, streaming, backgroundPending, messages, reference, referenceAvailable, referenceReplyId, invalidReferencePrompt, uid, threadId, history, model, isPro, effort, isEn, isGuest, onRequireAuth, isUltra, ultraModel, freedomSelected, t, routeScope, jumpToLatest, assistantAppearance],
  );

  const copyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {}
  }, []);

  const voice = useVoiceInput({ value: input, onChange: setInput, locale: lang, t });

  const retryLastUserMessage = useCallback(() => {
    if (streaming||backgroundPending||reference) return;
    const reply = messages.at(-1), user = messages.at(-2);
    if (reply?.role === "assistant" && user?.role === "user") void sendMessage(user.content, reply.id);
  }, [messages, streaming, backgroundPending, reference, sendMessage]);

  const activeEffort = isPro ? effort : "low";
  const modelDisplayName =
    (freedomSelected ? FREEDOM_PROFILE.shortName : model === "f1" ? "F1" : model === "chat" ? "Chat" : "Instinct") +
    " · " +
    (activeEffort === "xhigh"
      ? "Max"
      : activeEffort === "high"
        ? "High"
        : activeEffort === "medium"
          ? "Med"
          : activeEffort === "minimal"
            ? "Min"
            : activeEffort === "none"
              ? "Off"
              : "Low");

  const visibleFoxState = voice.isRecording ? "listening" : voice.isTranscribing || (backgroundPending && foxState==="idle") ? "thinking" : foxState;
  const visibleFoxDetail = voice.isRecording ? "" : voice.isTranscribing
    ? (isEn ? "Transcribing…" : "Распознаю речь…") : foxDetail;
  useEffect(() => {
    onFoxActivity({state: visibleFoxState, detail: visibleFoxDetail});
  }, [onFoxActivity, visibleFoxState, visibleFoxDetail]);

  const leaveForConversation = () => {
    onCloseFoxMenu();
    onReturnToConversation();
  };
  const requireAuthFromMenu = () => {
    onCloseFoxMenu();
    onRequireAuth();
  };
  const decisionIdle = !streaming && !backgroundPending && !manualActive && !voice.isRecording && !voice.isTranscribing;
  const requestDecision = async (source: string, locale: "en" | "ru", signal: AbortSignal): Promise<unknown> => {
    const current=auth.currentUser,slot=actionRef.current;
    const valid=()=>!signal.aborted&&!!slot&&slot===actionRef.current&&slot.scope===routeRef.current&&!!current&&current===auth.currentUser&&current.uid===uid&&!current.isAnonymous;
    if(!decisionOpen||!decisionIdle||!validDecisionSource(source)||!valid())throw Error("401");
    const token=await current!.getIdToken();
    if(!token||!valid())throw Error("401");
    const proof=getStoredSubscriptionProof(uid!);
    const response=await fetch("/api/playbook-step?purpose=decision-inbox",{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
      headers:{"content-type":"application/json",authorization:"Bearer "+token,...(proof?{"x-igseek-sub-proof":proof}:{})},
      body:JSON.stringify({workspace:"chat",textOnly:true,purpose:"decision-inbox",source,locale,model,reasoningEffort:activeEffort,
        ...(!isPro&&!isUltra&&!proof&&!ultraModel?{freeBasic:true}:{}),...(isUltra&&ultraModel?{ultraModel}:{} )})});
    if(!response.ok)throw Error(String(response.status));
    const data=await response.json();
    if(!valid())throw Error("401");
    return data;
  };
  const requestFormula = async (source: string, locale: "en" | "ru", signal: AbortSignal): Promise<unknown> => {
    const current=auth.currentUser,slot=actionRef.current;
    const valid=()=>!signal.aborted&&!!slot&&slot===actionRef.current&&slot.scope===routeRef.current&&!!current&&current===auth.currentUser&&current.uid===uid&&!current.isAnonymous;
    if(!formulaOpen||!decisionIdle||!validFormulaSource(source)||!valid())throw Error("401");
    const token=await current!.getIdToken();
    if(!token||!valid())throw Error("401");
    const proof=getStoredSubscriptionProof(uid!);
    const response=await fetch("/api/playbook-step?purpose=live-formula",{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
      headers:{"content-type":"application/json",authorization:"Bearer "+token,...(proof?{"x-igseek-sub-proof":proof}:{})},
      body:JSON.stringify({workspace:"chat",textOnly:true,purpose:"live-formula",source,locale,model,reasoningEffort:activeEffort,
        ...(!isPro&&!isUltra&&!proof&&!ultraModel?{freeBasic:true}:{}),...(isUltra&&ultraModel?{ultraModel}:{} )})});
    if(!response.ok)throw Error(String(response.status));
    const data=await response.json();
    if(!valid())throw Error("401");
    return data;
  };
  useEffect(()=>{
    if(currentAction?.assistantId&&!messages.some(m=>m.id===currentAction.assistantId&&!m.stopped&&!m.error))clearConversationAction();
  },[currentAction,messages,clearConversationAction]);
  const closeInline=()=>clearConversationAction(true);
  const draftAvailable=(block:string)=>decisionIdle&&!reference&&!sources.length&&addBriefToDraft(input,block)!==null;
  const insertDraft=(block:string)=>{
    if(!actionRef.current||!decisionIdle||active.current||manualActiveRef.current||reference||sources.length||auth.currentUser?.uid!==uid)return false;
    const next=addBriefToDraft(input,block);if(next===null)return false;
    setInput(next);clearConversationAction(true,isEn?"Added to your draft. Nothing was sent.":"Добавлено в черновик. Сообщение не отправлено.");return true;
  };
  const inlineTool=(slot:InlineAction)=>{
    if(!uid||isGuest||slot.owner!==uid||slot.scope!==routeScope)return null;
    const a=slot.action;
    const common={inline:true,open:true,en:isEn,onOpenChange:(open:boolean)=>{if(!open)closeInline();},restoreFocus:()=>inputRef.current?.focus({preventScroll:true})};
    const label=isUltra&&ultraModel?ultraModel+" · "+activeEffort:modelDisplayName;
    switch(a.action){
      case "living-conclusion":return <AssistantLivingConclusion {...common}/>;
      case "decision-inbox":return <AssistantDecisionInbox {...common} initialSource={a.source} initialCards={a.cards}
        request={requestDecision} canAsk={decisionIdle} modelLabel={label} canInsert={draftAvailable} onInsert={insertDraft}/>;
      case "live-formula":return <AssistantLiveFormula {...common} initialSource={a.source} initialFormula={a.formula}
        request={requestFormula} canAsk={decisionIdle} modelLabel={label}/>;
      case "run-task":return <AssistantTaskRunner inline initialGoal={a.source} onClose={closeInline} uid={uid} isGuest={isGuest}
        onRequireAuth={onRequireAuth} en={isEn} model={model} ultraModel={isUltra?ultraModel:undefined} effort={activeEffort}/>;
      case "brief":return <AssistantBrief inline onClose={closeInline} uid={uid} thread={threadId} en={isEn} canInsert={draftAvailable} onInsert={insertDraft}/>;
      case "sources":return <AssistantSources inline onClose={closeInline} uid={uid} en={isEn} disabled={!decisionIdle||Boolean(reference)} sources={sources} change={setSources}/>;
    }
  };
  // Direct local access is intentionally separate from model receipts. It keeps
  // device-only tools usable offline and never invents a model turn or a result.
  const manualAvailable=decisionIdle&&!reference&&!githubRequest&&!currentAction;
  const openInlineManually=(action:AssistantConversationAction["action"])=>{
    if(action!=="live-formula" && !requireTool("advanced_assistant"))return;
    if(!manualAvailable||actionRef.current||active.current||manualActiveRef.current)return;
    if(!uid||isGuest||auth.currentUser?.uid!==uid||auth.currentUser.isAnonymous){onRequireAuth();return;}
    const slot:InlineAction={scope:routeScope,owner:uid,origin:"manual",action:{id:"manual_"+crypto.randomUUID(),action}};
    actionRef.current=slot;setConversationAction(slot);jumpToLatest();
  };
  const menuButton = "ig-fox-menu-button";
  return (
    <div className="ig-assistant-view flex flex-col flex-1 min-h-0 w-full max-w-3xl mx-auto px-4 sm:px-6">
      {controlsHost && createPortal(
        <div className="ig-fox-menu-tools" aria-label={isEn ? "Assistant tools" : "Инструменты ассистента"} role="group">
          <AssistantThreadPicker {...history} focusOnMount={false} isEn={isEn} streaming={streaming}
            select={id => { history.select(id); leaveForConversation(); }}
            create={() => { history.create(); leaveForConversation(); }} />
          {messages.length > 0 && <button type="button" className={menuButton}
            onClick={() => { history.create(); leaveForConversation(); }}>
            <SquarePen aria-hidden="true" size={16} />{isEn ? "New assistant chat" : "Новый диалог ассистента"}
          </button>}
          <button type="button" className={menuButton} aria-haspopup="dialog"
            onClick={event => isGuest ? requireAuthFromMenu() : openWorkspace("settings", event.currentTarget)}>
            <Settings aria-hidden="true" size={16} />{isEn ? "Assistant settings" : "Настройки ассистента"}
          </button>
          <button type="button" className={menuButton} aria-haspopup="dialog"
            onClick={event => isGuest ? requireAuthFromMenu() : openWorkspace("briefing", event.currentTarget)}>
            <Mail aria-hidden="true" size={16} />{isEn ? "Briefing & Autopilot" : "Брифинг и Автопилот"}
          </button>
          <DeviceConnectorTool uid={uid} isGuest={isGuest} en={isEn}
            initialCode={devicePairCode} clearCode={() => clearDevicePairCode?.()} onRequireAuth={requireAuthFromMenu}
            answer={messages.slice().reverse().find(m => m.role === "assistant" && !m.pending && !m.stopped && !m.error && !!m.content.trim())?.content || ""} />
          <button type="button" className={menuButton} aria-haspopup="dialog"
            onClick={event => {
              if (isGuest || !uid) { requireAuthFromMenu(); return; }
              senseTrigger.current = event.currentTarget;
              setSenseScope(routeScope);
            }}>
            <UsersRound aria-hidden="true" size={16} />{isEn ? "Meaning check" : "Сверка смыслов"}
          </button>
          {!isGuest && uid && <AssistantSenseCheck open={senseOpen} en={isEn}
            onOpenChange={open => setSenseScope(open ? routeScope : null)}
            restoreFocus={() => {
              const trigger = senseTrigger.current;
              (trigger?.isConnected ? trigger : inputRef.current)?.focus({ preventScroll: true });
            }} />}
          {!isPro && <button type="button" className={menuButton} onClick={() => { onCloseFoxMenu(); onOpenPro(); }}>
            <ArrowUpRight aria-hidden="true" size={16} />{isEn ? "Plans & key" : "Тариф и ключ"}
          </button>}
          {isPro && onSelectEffort && <div className="ig-fox-menu-effort" role="group"
            aria-label={isEn ? "Reasoning effort level" : "Глубина рассуждений"}>
            <span>{isEn ? "Reasoning effort" : "Глубина рассуждений"}</span>
            <div>{PRO_EFFORT_PRESETS.map(preset => <button key={preset.id} type="button" aria-pressed={effort === preset.id}
              onClick={() => onSelectEffort(preset.id)}>{preset.label}</button>)}</div>
          </div>}
        </div>,
        controlsHost,
      )}

      {(history.storageFailed || transcriptNotSaved || draftNotSaved) && <p role="status" className="text-xs text-muted-foreground">
        {isEn ? "Browser storage is unavailable. Recent changes may not survive a reload." : "Хранилище браузера недоступно. После перезагрузки последние изменения могут пропасть."}
      </p>}

      {/* Scrollable Chat Feed */}
      <div ref={floatHostRef} data-fox-float-host={hasTurns ? "" : undefined} className="relative min-h-0 flex-1">
        <div
          ref={feedRef}
          data-fox-float-feed={hasTurns ? "" : undefined}
          role="region"
          aria-label={isEn ? "Assistant conversation" : "Диалог с ассистентом"}
          tabIndex={0}
          className="ig-a-feed h-full overflow-y-auto overscroll-contain py-3 space-y-4"
          onScroll={onFeedScroll}
        >
        {messages.length === 0 && localTool ? null : messages.length === 0 ? (
          <AssistantWelcome lang={lang} displayName={assistantDisplayName} appearance={assistantAppearance} />
        ) : (
          messages.map((m, idx) => {
            const preview = m.role === "assistant" ? browserPreviews.find(row => row.id === m.id)?.frame || m.browserPreview : undefined;
            const isLast = idx === messages.length - 1;
            const isMsgStreaming = streaming && m.pending === true && m.id === active.current?.id;
            return (
              <div
                key={m.id}
                data-guided-latest={isLast && m.role==="assistant" && m.artifacts?.some(a => a.kind==="guided_choices") ? "" : undefined}
                data-guided-message={m.role==="assistant" ? "" : undefined}
                data-assistant-turn={m.role}
                data-assistant-arrival={arrivingTurns.current?.[m.role] === m.id || undefined}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                {m.role === "assistant" && (
                  <AssistantToolReceipt
                    items={m.activities}
                    waiting={isMsgStreaming && !preview && !m.content && !m.webImages?.length && !m.artifacts?.length}
                    reasoning={false}
                    streaming={isMsgStreaming}
                    stopped={m.stopped}
                  />
                )}
                {backgroundRunning(m.backgroundStatus,m.backgroundDeadline)&&<div className="my-2 flex items-center gap-2 text-sm text-muted-foreground"><span className="animate-pulse">●</span>{isEn?"Running in the background. You can close the app.":"Работает в фоне. Можно закрыть приложение."}<button className="underline" onClick={stopStreaming}>{isEn?"Stop":"Остановить"}</button></div>}
                {m.backgroundSaveFailed&&<div role="status" className="my-2 text-sm text-amber-600">{isEn?(m.backgroundLocalSaved?"Cloud save unconfirmed. Saved on this device.":"Cloud save unconfirmed. Keep or copy the visible reply."):(m.backgroundLocalSaved?"Облачное сохранение не подтверждено. Ответ сохранён на этом устройстве.":"Облачное сохранение не подтверждено. Ответ виден только сейчас.")}</div>}
                {preview && <AssistantBrowserPreview workspaceFiles frame={preview} en={isEn} control={!isGuest && messages.filter(x=>browserPreviews.some(p=>p.id===x.id)||x.browserPreview).at(-1)?.id===m.id ? browserControl : undefined} onManualChange={manualChanged} />}
                {(m.content || m.role === "user") && (
                  <div
                    data-guided-fallback={m.role==="assistant" && isGuidedHistoryText(m.content) ? "" : undefined}
                    data-assistant-bubble={m.role}
                    data-deck-source={m.role === "assistant" && !m.phoneTurn ? "" : undefined}
                    className={`max-w-[88%] min-w-0 rounded-xl px-4 py-3 text-[14px] leading-relaxed break-words [overflow-wrap:anywhere] ${
                      m.role === "user"
                        ? "bg-[var(--brand)] text-white whitespace-pre-wrap"
                        : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    {m.role === "assistant" && (m.phoneTurn || isGuidedHistoryText(m.content)) ? <span className="whitespace-pre-wrap">{m.content}</span> : m.role === "assistant" ? <AssistantMarkdown content={m.content} streaming={isMsgStreaming} /> : m.content}
                  </div>
                )}
                {m.phoneTurn && m.role === "assistant" && <div role="status" className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Smartphone aria-hidden="true" size={14} /><span>IGseek Action · {isEn ? "not saved" : "без сохранения"}
                    {m.phoneBudget && <span className="block">{actionBudgetText(m.phoneBudget, isEn)}</span>}
                  </span>
                </div>}
                {m.role==="assistant"&&currentAction?.assistantId===m.id&&!m.pending&&!m.stopped&&!m.error&&
                  <div key={currentAction.action.id} className="mt-2 w-full min-w-0">{inlineTool(currentAction)}</div>}
                {canAnchorAssistantTurn(m)&&<AssistantReferenceAction en={isEn} selected={reference?.id===m.id&&reference.content===m.content}
                  replace={Boolean(reference)&&reference?.id!==m.id}
                  disabled={streaming||Boolean(backgroundPending)||Boolean(sources.length)||manualActive||Boolean(githubRequest)||!!currentAction}
                  onSelect={()=>{if(active.current||manualActiveRef.current||actionRef.current||sources.length||githubRequest)return;setReference(prev=>prev?.id===m.id&&prev.content===m.content?null:{id:m.id,content:m.content});}} />}
                {m.role === "assistant" && m.id===referenceReplyId&&<p className="mt-1 text-[11px] text-muted-foreground">{isEn?"Text-only request with a reference · not saved":"Текстовый запрос с опорой · без сохранения"}</p>}
                {m.role === "assistant" && m.webImages?.length ? (
                  <div className="mt-2 w-full min-w-0 max-w-[88%] space-y-2">
                    {m.webImages.map(card => <WebImageCard key={card.id} payload={card} t={t} />)}
                  </div>
                ) : null}
                {m.role==="assistant" && m.tabTransitions?.length ? <TabRecommendationCard value={m.tabTransitions[0]} origin="assistant" requestText={messages[idx-1]?.role==="user" && !messages[idx-1].sourceTurn && !messages[idx-1].sourceNames?.length ? messages[idx-1].content : undefined}/> : null}
                {m.role === "assistant" && m.artifacts?.length ? (
                  <div className="mt-2 w-full min-w-0 space-y-2">
                    {m.artifacts.map(a => <ArtifactCard key={a.id} messageId={m.id} artifact={a} t={t} archiveOwner={castContext.ownerId} castContext={castContext} />)}
                  </div>
                ) : null}
                {m.role === "assistant" && !m.actionTurn && !!m.content && !isMsgStreaming && !m.pending && !m.stopped && !m.error && (!m.backgroundStatus || m.backgroundStatus === "complete") && <AssistantSlideStudio key={m.id+":"+displayPlan} en={isEn} admit={()=>requireTool("presentation")} />}
                {m.sourceNames?.length ? <p className="mt-1 max-w-[88%] break-all text-xs text-muted-foreground">{isEn ? "Sources: " : "Источники: "}{m.sourceNames.join(", ")}</p> : null}
                {m.error && <p role="alert" className="mt-1 text-sm text-destructive">{m.error}</p>}
                {m.role === "assistant" && !isMsgStreaming && (m.content || m.error || m.stopped) && (
                  <div className="ig-a-turn-actions mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                    {m.content && <button
                      type="button"
                      onClick={() => void copyMessage(m.id, m.content)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                    >
                      {copiedId === m.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={1.5} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      )}
                      {copiedId === m.id ? (isEn ? "Copied" : "Скопировано") : (isEn ? "Copy" : "Копировать")}
                    </button>}
                    {isLast && !reference && m.id!==referenceReplyId && !m.sourceTurn && !sources.length && messages[idx - 1]?.role === "user" && (
                      <button
                        type="button"
                        onClick={retryLastUserMessage}
                        title={isEn?"Ordinary retry without a reply reference":"Обычный повтор без опоры ответа"}
                        aria-description={isEn?"Ordinary retry without a reply reference":"Обычный повтор без опоры ответа"}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                        {isEn ? "Retry" : "Повторить"}
                      </button>
                    )}
                    {onOpenEngine && (
                      <button
                        type="button"
                        onClick={onOpenEngine}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        {isEn ? "Engine" : "В Engine"}
                      </button>
                    )}
                  </div>
                )}
                {m.role === "assistant" && m.workspaceCards && m.workspaceCards.length > 0 && (
                  <div className="w-full max-w-[88%]">
                    {m.workspaceCards.map((card) => (
                      <AssistantWorkspaceCard
                        key={card.id}
                        turnScope={JSON.stringify([uid || "guest", m.id])}
                        card={card}
                        isEn={isEn}
                        isGuest={isGuest}
                        onRequireAuth={onRequireAuth}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        {uid && !isGuest && messages.some(m=>!m.phoneTurn) && !messages.some(m=>m.browserPreview||browserPreviews.some(p=>p.id===m.id)) && <DialogBrowserResume key={JSON.stringify([uid,threadId])} owner={uid} dialog={threadId} en={isEn} control={browserControl} onManualChange={manualChanged}/>}
        {localTool && <LocalFeaturePanel key={localToolScope+localTool.tool} tool={localTool.tool}
          en={isEn} owner={castContext.ownerId} scopeId={"kitsun/"+threadId} initialRequest={localTool.request}
          sources={localTool.tool==="canon" && castContext.ownerId ? canonDialogueSources(messages.filter(m=>!m.actionTurn&&!m.sourceTurn&&!m.pending&&!m.stopped&&!m.error&&
            !m.activities?.length&&!m.browserPreview&&!m.workspaceCards?.length&&!m.artifacts?.length&&!m.webImages?.length&&!m.sourceNames?.length),isEn):undefined}
          onClose={()=>{setLocalLaunch(null);requestAnimationFrame(()=>inputRef.current?.focus({preventScroll:true}));}}/>}
        {currentAction?.origin==="manual"&&<div key={currentAction.action.id} className="w-full min-w-0">
          <p className="mb-1 text-xs text-muted-foreground">{isEn?"Opened manually. No AI request was made.":"Открыто вручную. Запрос к ИИ не отправлялся."}</p>
          {inlineTool(currentAction)}
        </div>}
        </div>
        {awayFromLatest && messages.length > 0 && (
          <button
            type="button"
            onPointerDown={event => {
              // Keep the composer from collapsing and moving this target before pointerup.
              if (document.activeElement === inputRef.current) event.preventDefault();
            }}
            onClick={() => { jumpToLatest(); feedRef.current?.focus({ preventScroll: true }); }}
            className="absolute bottom-2 right-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-medium text-foreground shadow-sm"
          >
            <ArrowDown aria-hidden="true" className="h-4 w-4" />
            {isEn ? "Jump to latest" : "К последнему сообщению"}
          </button>
        )}
      </div>

      {/* Reuse the chat input contract with Assistant-only tools and material. */}
      {!localTool && <div className="seek-foot px-0 pb-2">
        {githubRequest && <GitHubLookup key={githubRequest} text={githubRequest} ru={lang === "ru"} close={() => setGithubRequest("")} />}
        {manualActive&&<p role="status" className="px-3 py-1 text-xs text-muted-foreground">{isEn?"Return browser control to AI before sending a new message.":"Верни управление браузером ИИ, чтобы отправить новое сообщение."}</p>}
        {reference&&<AssistantReferencePanel reference={reference} en={isEn} busy={streaming||Boolean(backgroundPending)}
          stale={!referenceAvailable} conflict={Boolean(sources.length)} invalidPrompt={invalidReferencePrompt} onClear={()=>setReference(null)} />}
        {sources.some(s=>s.dataUrl)&&interactiveFeatureIntent(input)!=="quiz"&&<p role="status" className="px-3 py-1 text-xs text-muted-foreground">{isEn?"Photos are used for quizzes. Ask to create a quiz from the photo.":"Фото используются для тестов. Попросите создать тест по фото."}</p>}
        <Composer
          assistant={{ displayName: assistantDisplayName, attachment: <AssistantSources key={JSON.stringify([uid, threadId])} compact uid={uid} en={isEn}
            onBackToMessage={() => inputRef.current?.focus({ preventScroll: true })}
            disabled={streaming || Boolean(backgroundPending) || Boolean(reference)||Boolean(currentAction)} sources={sources} change={setSources} /> }}
          value={input}
          change={setInput}
          field={inputRef}
          send={() => { void sendMessage(); }}
          mic={voice.toggle}
          recording={voice.isRecording}
          transcribing={voice.isTranscribing}
          busy={streaming||Boolean(backgroundPending)}
          disabled={Boolean(currentAction)||manualActive || voice.isRecording || voice.isTranscribing || (sources.some(s=>s.dataUrl)&&interactiveFeatureIntent(input)!=="quiz") || Boolean(reference&&(!referenceAvailable||sources.length||invalidReferencePrompt))}
          stop={stopStreaming}
          model={modelDisplayName}
          choose={() => onOpenModel?.()}
          admit={requireTool}
          plugins={[
            {
              icon: Smartphone, label: "IGseek Action",
              disabled: streaming || Boolean(backgroundPending || currentAction || reference || sources.length) || manualActive,
              run: () => {
                if (!hasDeviceBridge()) { toast.info(phoneOnly(isEn)); return; }
                if (isGuest || !uid) { onRequireAuth(); return; }
                setInput(prev => phoneIntent(prev) ? prev : phonePrefix() + prev);
                requestAnimationFrame(() => inputRef.current?.focus({preventScroll:true}));
              },
            },
            {icon:NotebookPen,feature:"canon", label:"IGseek Canon",disabled:streaming||Boolean(backgroundPending)||Boolean(currentAction)||manualActive,run:()=>openLocalTool("canon")},
            {icon:Paperclip,feature:"twin", label:"IGseek Twin",disabled:streaming||Boolean(backgroundPending)||Boolean(currentAction)||manualActive,run:()=>openLocalTool("twin")},
            {icon:ChartNoAxesCombined,feature:"advanced_assistant", label:isEn?"Open Living conclusion":"Открыть Живой вывод",disabled:!manualAvailable,run:()=>openInlineManually("living-conclusion")},
            {icon:ListChecks,feature:"advanced_assistant", label:isEn?"Open Decision Inbox":"Открыть Разбор намерения",disabled:!manualAvailable,run:()=>openInlineManually("decision-inbox")},
            {icon:Calculator,label:isEn?"Open Live Formula":"Открыть Живую формулу",disabled:!manualAvailable,run:()=>openInlineManually("live-formula")},
            {icon:Play,feature:"advanced_assistant", label:isEn?"Open file task":"Открыть задачу по файлам",disabled:!manualAvailable,run:()=>openInlineManually("run-task")},
            {icon:NotebookPen,feature:"advanced_assistant", label:isEn?"Open conversation brief":"Открыть памятку диалога",disabled:!manualAvailable,run:()=>openInlineManually("brief")},
            {icon:Paperclip,feature:"advanced_assistant", label:isEn?"Select sources in chat":"Выбрать источники в чате",disabled:!manualAvailable,run:()=>openInlineManually("sources")},
            { icon: Globe, label: "GitHub", disabled:Boolean(reference), run: () => isGuest || !uid ? onRequireAuth() : setGithubRequest("GitHub") },
            {
              icon: Terminal,
              feature:"debian_terminal", label: isEn ? "Debian Terminal" : "Терминал Debian",
              disabled:Boolean(reference),
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Run in Debian terminal: " : "Выполни в терминале Debian: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Globe,
              feature:"debian_browser", label: isEn ? "Agent Browser" : "Браузер агента",
              disabled:Boolean(reference),
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Open in the browser, show a screenshot and summarize: " : "Открой в браузере, покажи снимок и кратко опиши: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Film,
              feature:"create_vector_animation", label: isEn ? "Vector animation" : "Векторная анимация",
              disabled:Boolean(reference),
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Create an interactive vector animation: " : "Создай интерактивную векторную анимацию: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Users,
              feature:"spawn_subagent", label: isEn ? "Spawn Subagent" : "Запустить субагента",
              disabled:Boolean(reference),
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Spawn subagents to handle: " : "Запусти субагентов для задачи: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Mail,
              label: isEn ? "Gmail / Calendar" : "Почта / Календарь",
              disabled:Boolean(reference),
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Check my Gmail and Calendar for today" : "Проверь мою почту Gmail и календарь на сегодня"));
                inputRef.current?.focus();
              },
            },
            {
              icon: Bot,
              label: isEn ? "Model & Effort" : "Модель и Effort",
              run: () => onOpenModel?.(),
            },
          ]}
        />
      </div>}

      {/* Full Assistant Pro Modal (Briefing / Inbox Zero / Autopilot / Settings) */}
      {workspaceTab && !isGuest && (
        <AssistantPanel
          initialTab={workspaceTab}
          returnFocusTo={workspaceTrigger.current}
          onSignIn={() => {
            setWorkspaceTab(null);
            requireAuthFromMenu();
          }}
          onClose={() => setWorkspaceTab(null)}
        />
      )}
    </div>
  );
}
