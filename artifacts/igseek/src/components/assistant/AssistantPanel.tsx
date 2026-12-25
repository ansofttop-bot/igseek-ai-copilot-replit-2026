import { runGitHub, wantsGitHub } from "@/lib/github-agent";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calendar, CheckCircle2, CircleDashed, ExternalLink, Loader2, Mail, RefreshCw, Save, ShieldCheck, XCircle, HelpCircle, ListTodo, Bell } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { assistantRequest, subscribeAssistantPush } from "@/lib/assistant-client";
import { auth } from "@/lib/firebase";
import { clearWorkspaceAccessToken, connectGoogleWorkspace, getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import type { AssistantPlan, AssistantSource, AssistantStatus, AssistantStep, Briefing, InboxItem, StepResult } from "@/lib/assistant-contract";

export type AssistantPanelTab = "briefing" | "inbox" | "autopilot" | "settings";
type RPlan = AssistantPlan & { reviewed?: boolean };
const safeUrl = (u?: string) => { try { const x = new URL(u || ""); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch { return ""; } };
const key = (k: string) => `igseek-assistant-${k}:${auth.currentUser?.uid ?? "anon"}`;
type InboxData = { items: InboxItem[]; sources: AssistantSource[]; warnings: string[] };
const TABS: Array<{ id: AssistantPanelTab; label: string }> = [
  { id: "briefing", label: "Брифинг" }, { id: "inbox", label: "Inbox Zero" },
  { id: "autopilot", label: "Автопилот" }, { id: "settings", label: "Настройки" },
];
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const KIND: Record<AssistantStep["kind"], string> = { event: "Событие", task: "Задача", email: "Письмо", reminder: "Напоминание", complete_task: "Завершить задачу", move_event: "Перенести событие" };
const PRIO: Record<InboxItem["priority"], string> = { reply: "Ответить", important: "Важно", later: "Позже" };
const fmt = (v?: string | null) => { if (!v) return ""; const d = new Date(v); return isNaN(d.getTime()) ? v : d.toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" }); };
const msg = (e: unknown) => (e instanceof Error ? e.message : "Неизвестная ошибка");

function Err({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return <div role="alert" data-testid="status-error" className="flex flex-wrap items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-[9rem] flex-1 break-words">{text}</span>
    {onRetry && <Button size="sm" variant="outline" onClick={onRetry} data-testid="button-retry">Повторить</Button>}
  </div>;
}
function Empty({ title, hint }: { title: string; hint: string }) {
  return <div className="rounded-xl border border-dashed p-6 text-center"><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{hint}</p></div>;
}
function Rows() { return <div className="space-y-2" aria-busy="true">{[0, 1, 2].map(i => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>; }
function ResultBadge({ r }: { r?: StepResult }) {
  if (!r) return <span className="text-xs text-muted-foreground">не выполнено</span>;
  const m = { done: [CheckCircle2, "Готово", "text-emerald-600"], failed: [XCircle, "Ошибка", "text-destructive"], uncertain: [HelpCircle, "Неизвестно, проверьте вручную", "text-amber-600"], running: [Loader2, "Выполняется", "text-muted-foreground"] } as const;
  const [Icon, label, cls] = m[r.state];
  return <span className={`inline-flex items-center gap-1 text-xs ${cls}`} data-testid="status-step-result"><Icon className={`h-3.5 w-3.5 ${r.state === "running" ? "animate-spin" : ""}`} />{label}
    {safeUrl(r.url) && <a href={safeUrl(r.url)} target="_blank" rel="noreferrer" className="underline">открыть</a>}</span>;
}

export function AssistantPanel({
  onClose,
  onSignIn,
  nativeLayout = false,
  initialTab = "briefing",
  returnFocusTo,
}: {
  onClose: () => void;
  onSignIn?: () => void;
  nativeLayout?: boolean;
  initialTab?: AssistantPanelTab;
  returnFocusTo?: HTMLButtonElement | null;
}) {
  const activeSection = useRef<HTMLButtonElement>(null);
  const dismissed = useRef(false);
  const pushSupported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const [tab, setTab] = useState<AssistantPanelTab>(initialTab);
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [statusErr, setStatusErr] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [oauthLink, setOauthLink] = useState("");
  const [notice, setNotice] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [inbox, setInbox] = useState<InboxData | null>(null);
  const [style, setStyle] = useState(() => sessionStorage.getItem(key("style")) || "");
  const [prompt, setPrompt] = useState(() => sessionStorage.getItem(key("prompt")) || "");
  const [plan, setPlan] = useState<RPlan | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  const [confirmedPreview, setConfirmedPreview] = useState<string | null>(null);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);
  const scrollPane = useRef<HTMLDivElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const planCard = useRef<HTMLDivElement>(null);
  const showingPreview = useRef(false);
  const [settings, setSettings] = useState<AssistantStatus["settings"] | null>(null);
  const settingsTouched = useRef(false);
  const styleTouched = useRef(!!style);

  useEffect(() => { sessionStorage.setItem(key("prompt"), prompt); }, [prompt]);
  useEffect(() => { sessionStorage.setItem(key("style"), style); }, [style]);

  const uidRef = useRef(auth.currentUser?.uid ?? null);
  useEffect(() => auth.onAuthStateChanged(u => {
    const uid = u?.uid ?? null; if (uid === uidRef.current) return; uidRef.current = uid;
    ++requestId.current;
    setOauthLink("");
    settingsTouched.current = false; styleTouched.current = false;
    setStatus(null); setBriefing(null); setInbox(null); setPlan(null); setDirty(false); setConfirmedPreview(null); setSettings(null); setNotice(""); setActionErr("");
    setPrompt(uid ? sessionStorage.getItem(key("prompt")) || "" : ""); setStyle(uid ? sessionStorage.getItem(key("style")) || "" : "");
    if (uid) void loadStatusRef.current(); else setStatusErr("Войдите в аккаунт IGseek.");
  }), []);
  const requestId = useRef(0);
  const loadStatus = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const s = await assistantRequest<AssistantStatus>("status", { timezone: tz() });
      if (id !== requestId.current) return;
      setStatus(s); setStatusErr("");
      if (s.offlineConnected) setOauthLink("");
      if (!settingsTouched.current) setSettings(s.settings);
      if (!styleTouched.current && s.settings.style) setStyle(s.settings.style);
      setBriefing(b => b ?? s.latestBriefing);
      setPlan(p => {
        if (!p) return p;
        const fresh = s.plans.find(x => x.id === p.id);
        if (!fresh) return p;
        // Preserve unsaved local edits. Once execution started, the stored steps
        // are authoritative: never show a result next to a different draft.
        if (dirtyRef.current && !Object.keys(fresh.results).length) return p;
        return fresh;
      });
    } catch (e) { if (id === requestId.current) { setStatus(null); setStatusErr(msg(e)); } }
  }, []);
  const loadStatusRef = useRef(loadStatus); loadStatusRef.current = loadStatus;
  useEffect(() => { void loadStatus(); const f = () => void loadStatus(); window.addEventListener("focus", f); return () => window.removeEventListener("focus", f); }, [loadStatus]);

  const run = async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(key); setActionErr(""); setNotice("");
    try { return await fn(); } catch (e) { setActionErr(msg(e)); return undefined; } finally { setBusy(""); if (key !== "connect") void loadStatusRef.current(); }
  };
  const openSub = () => { onClose(); window.dispatchEvent(new Event("igseek:open-subscription")); };
  const openPlan = (p: RPlan) => { setPlan(p); setDirty(!p.reviewed); setConfirmedPreview(null); setTab("autopilot"); };

  const genBriefing = () => run("briefing", async () => { setBriefing(await assistantRequest<Briefing>("briefing", { timezone: tz() })); });
  const loadInbox = () => run("inbox", async () => { setInbox(await assistantRequest<InboxData>("inbox", { timezone: tz() })); });
  const draft = (sourceId: string) => run("draft:" + sourceId, async () => openPlan(await assistantRequest<RPlan>("draft", { sourceId, style })));
  const gitTask = useRef<AbortController | null>(null);
  useEffect(() => () => gitTask.current?.abort(), []);
  const makePlan = () => run("plan", async () => {
    if (!wantsGitHub(prompt)) return openPlan(await assistantRequest<RPlan>("plan", { prompt, timezone: tz() }));
    gitTask.current?.abort();
    gitTask.current = new AbortController();
    setNotice(await runGitHub({workspace:"assistant",goal:prompt,signal:gitTask.current.signal}));
  });
  const quick = (src: AssistantSource, kind: "move_event" | "complete_task") => run(kind + src.id, async () => openPlan(await assistantRequest<RPlan>("plan", {
    prompt: kind === "complete_task" ? `Отметить задачу выполненной: ${src.title}` : `Предложить перенос события: ${src.title}`,
    timezone: tz(), sourceId: src.id, kind, ...(kind === "move_event" ? { start: src.start, end: src.end } : {}) })));
  const savePlan = () => plan && run("save", async () => { const p = await assistantRequest<RPlan>("savePlan", { planId: plan.id, title: plan.title, steps: plan.steps }); setPlan(p); setDirty(false); setNotice("План сохранён."); });
  const execute = () => plan && confirming && !busy && run("execute", async () => {
    // A failed or outdated confirmation must not remain armed for another click.
    setConfirmedPreview(null);
    try {
      const p = await assistantRequest<RPlan>("execute", { planId: plan.id, confirmed: true, reviewRevision: confirmedPreview });
      setPlan(p);
      const st = Object.values(p.results).map(r => r.state); const done = st.filter(x => x === "done").length;
      setNotice(done === p.steps.length ? "Все шаги выполнены." : `Выполнено ${done} из ${p.steps.length}. Проверьте статус остальных шагов.`);
    } finally { window.dispatchEvent(new Event("igseek:assistant-workspace-updated")); }
  });
  const saveSettings = () => settings && run("settings", async () => { const s = await assistantRequest<AssistantStatus>("settings", { ...settings, style }); setStatus(s); settingsTouched.current = false; setNotice("Настройки сохранены."); });
  const connect = () => run("connect", async () => {
    // Open synchronously while the button still has browser user activation.
    const popup = window.open("about:blank", "_blank");
    setOauthLink("");
    try {
      if (popup) popup.opener = null;
      const { url } = await assistantRequest<{ url: string }>("connect");
      if (new URL(url).origin !== "https://accounts.google.com") throw new Error("Повторите вход в Google.");
      if (!popup || popup.closed) {
        setOauthLink(url);
        return;
      }
      popup.location.replace(url);
      setNotice("Завершите вход в Google и вернитесь к ассистенту.");
    } catch (error) {
      popup?.close();
      throw error;
    }
  });
  const disconnect = () => run("disconnect", async () => {
    if (status?.storageReady === false) {
      clearWorkspaceAccessToken();
      setNotice("Google отключён в этом сеансе. Фоновый доступ на сервере не изменён.");
    } else {
      setStatus(await assistantRequest<AssistantStatus>("disconnect"));
      setNotice("Google отключён.");
    }
    setBriefing(null); setInbox(null); setPlan(null);
  });
  const push = () => run("push", async () => { await subscribeAssistantPush(); await loadStatus(); setNotice("Уведомления включены на этом устройстве."); });

  const updStep = (id: string, patch: Partial<AssistantStep>) => { setPlan(p => p && { ...p, steps: p.steps.map(s => s.id === id ? { ...s, ...patch } : s) }); setDirty(true); setConfirmedPreview(null); };
  const srcMap = useMemo(() => new Map((briefing?.sources ?? []).concat(inbox?.sources ?? []).map(s => [s.id, s])), [briefing, inbox]);
  const hasResults = plan ? Object.keys(plan.results).length > 0 : false;
  const states = plan ? Object.values(plan.results).map(r => r.state) : [];
  const allDone = !!plan && plan.steps.every(s => plan.results[s.id]?.state === "done");
  const blocked = states.some(x => x === "uncertain" || x === "running") || allDone;
  // A save receipt replaces the draft. Do not allow edits or a switch to a different
  // history item until that receipt has arrived.
  const locked = hasResults || !!busy;
  // Bind the open confirmation screen to both the draft and execution state that
  // the user just reviewed. A focus refresh can discover work on another device.
  const previewKey = plan?.reviewRevision ?? null;
  const hasLocalEdits = dirty && !hasResults;
  const canReview = !!plan?.reviewed && !!previewKey && !hasLocalEdits && !blocked;
  const confirming = canReview && confirmedPreview !== null && confirmedPreview === previewKey;
  useEffect(() => {
    if (confirmedPreview && confirmedPreview !== previewKey) {
      setConfirmedPreview(null);
      setNotice("План обновился. Проверьте последние изменения перед выполнением.");
    }
  }, [confirmedPreview, previewKey]);
  useEffect(() => {
    const visible = confirming && tab === "autopilot";
    if (visible && !showingPreview.current) {
      // The confirmation follows the full editor and can start below the fold.
      // Focus the heading (not Execute), so keyboard and screen-reader users
      // start at the actual list of changes rather than skipping straight to it.
      const heading = confirmationHeading.current;
      const pane = scrollPane.current;
      const summary = heading?.parentElement;
      if (heading && pane && summary) {
        heading.focus({ preventScroll: true });
        // A nested scroll container may clip the heading even when it is inside
        // the dialog's own bounds. Keep the summary at the top of its scroll pane.
        pane.scrollTo({ top: pane.scrollTop + summary.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8, behavior: "instant" });
      }
    } else if (!visible && showingPreview.current && document.activeElement === document.body) {
      const target = reviewButton.current?.disabled ? planCard.current : reviewButton.current;
      target?.focus({ preventScroll: true });
    }
    showingPreview.current = visible;
  }, [confirming, tab]);
  const connectOnline = () => run("online", async () => { await connectGoogleWorkspace(auth.currentUser?.email); setNotice("Google подключён для текущей сессии."); });

  const previewOnly = status?.storageReady === false || !status?.aiConfigured;
  const recovery = !statusErr ? null : <div className="space-y-3">
    <Err text={statusErr} onRetry={loadStatus} />
    {!auth.currentUser ? onSignIn && <Button onClick={onSignIn}>Войти в IGseek</Button> :
      !getWorkspaceAccessToken() && <Button disabled={!!busy} onClick={connectOnline}>Подключить Google</Button>}
  </div>;
  const SourceActions = ({ s }: { s: AssistantSource }) => <div className="mt-2 flex flex-wrap gap-1.5">
    {safeUrl(s.url) && <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs"><a href={safeUrl(s.url)} target="_blank" rel="noreferrer" data-testid={`link-source-${s.id}`}><ExternalLink className="mr-1 h-3 w-3" />Открыть</a></Button>}
    {!previewOnly && s.kind === "task" && <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy} onClick={() => quick(s, "complete_task")} data-testid={`button-complete-${s.id}`}>{busy === "complete_task" + s.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <CheckCircle2 className="mr-1 h-3 w-3" />}Завершить</Button>}
    {!previewOnly && s.kind === "event" && <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy} onClick={() => quick(s, "move_event")} data-testid={`button-move-${s.id}`}>{busy === "move_event" + s.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Calendar className="mr-1 h-3 w-3" />}Перенести</Button>}
    {!previewOnly && s.kind === "email" && <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy} onClick={() => draft(s.id)} data-testid={`button-draft-${s.id}`}>{busy === "draft:" + s.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Mail className="mr-1 h-3 w-3" />}Черновик ответа</Button>}
  </div>;
  const icon = (k: AssistantSource["kind"]) => k === "event" ? <Calendar className="h-4 w-4" /> : k === "task" ? <ListTodo className="h-4 w-4" /> : <Mail className="h-4 w-4" />;

  const gate = (body: React.ReactNode) => {
    if (!status) return statusErr ? recovery : <Rows />;
    if (!status.isPro) return <div className="rounded-xl border p-5 text-sm"><p className="font-medium">Ассистент доступен в IGseek Pro</p><p className="mt-1 text-muted-foreground">Брифинг, разбор почты и автопилот работают с вашим Google-аккаунтом и требуют подписки.</p><Button className="mt-3" onClick={openSub} data-testid="button-open-subscription">Оформить Pro</Button></div>;
    if (!status.googleConnected) return <div className="rounded-xl border p-5 text-sm"><p className="font-medium">Подключите Google</p><p className="mt-1 text-muted-foreground">Нужен доступ к Календарю, Задачам и Gmail. Изменения выполняются только после вашего подтверждения.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={!!busy} onClick={connectOnline} data-testid="button-connect-google-online">{busy === "online" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Подключить Google</Button>
        {status.storageReady && status.oauthConfigured && <Button variant="outline" disabled={!!busy} onClick={connect} data-testid="button-connect-google">{busy === "connect" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}С фоновым доступом</Button>}</div>
      {(!status.storageReady || !status.oauthConfigured) && <p className="mt-2 text-xs text-muted-foreground">{status.storageReady ? "Фоновый вход Google не настроен." : "Хранилище недоступно. Можно просматривать брифинг и почту в этом сеансе."}</p>}</div>;
    if (previewOnly && tab === "autopilot") return <Empty title="Автопилот временно недоступен" hint="Для выполнения планов нужны хранилище и доступ к ИИ. Брифинг и почта доступны для просмотра." />;
    return body;
  };

  const briefingView = <div className="space-y-3">
    <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{briefing ? `Сформирован ${fmt(briefing.generatedAt)}` : "Сводка дня из Календаря, Задач и Gmail"}</p>
      <Button size="sm" onClick={genBriefing} disabled={!!busy} data-testid="button-generate-briefing">{busy === "briefing" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}{briefing ? "Обновить" : "Собрать брифинг"}</Button></div>
    {busy === "briefing" && <Rows />}
    {!briefing && busy !== "briefing" && <Empty title="Брифинга пока нет" hint="Нажмите «Собрать брифинг», чтобы получить сводку на сегодня." />}
    {briefing && <>
      <p className="whitespace-pre-wrap rounded-xl bg-muted/50 p-3 text-sm leading-relaxed" data-testid="text-briefing-summary">{briefing.summary}</p>
      {briefing.warnings.map((w, i) => <p key={i} className="text-xs text-amber-600">{w}</p>)}
      {briefing.conflicts.length > 0 && <div className="space-y-1">{briefing.conflicts.map((c, i) => <div key={i} className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs" data-testid={`status-conflict-${i}`}><AlertTriangle className="h-3.5 w-3.5 text-amber-600" />Конфликт: {srcMap.get(c.first)?.title ?? c.first} и {srcMap.get(c.second)?.title ?? c.second}</div>)}</div>}
      {briefing.priorities.length > 0 && <div><h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Приоритеты</h3><ol className="space-y-1 text-sm">{briefing.priorities.map((p, i) => <li key={i}><span className="font-medium">{srcMap.get(p.sourceId)?.title ?? p.sourceId}</span> <span className="text-muted-foreground">— {p.reason}</span></li>)}</ol></div>}
      <div className="space-y-2">{briefing.sources.length === 0 ? <Empty title="Источников нет" hint="На сегодня ничего не найдено." /> : briefing.sources.map(s => {
        const conflict = briefing.conflicts.some(c => c.first === s.id || c.second === s.id);
        return <div key={s.id} className="rounded-xl border p-3" data-testid={`card-source-${s.id}`}>
          <div className="flex items-start gap-2">{icon(s.kind)}<div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{s.title}</p>
            <p className="text-xs text-muted-foreground">{s.start ? `${fmt(s.start)}${s.end ? " – " + fmt(s.end) : ""}` : s.due ? `Срок: ${fmt(s.due)}` : s.from ?? ""}</p></div>
            {conflict && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-700">Конфликт</span>}</div>
          <SourceActions s={s} /></div>;
      })}</div>
    </>}
  </div>;

  const inboxView = <div className="space-y-3">
    {!previewOnly && <label className="block text-xs font-medium">Стиль писем
      <Textarea value={style} onChange={e => { styleTouched.current = true; setStyle(e.target.value); }} rows={2} placeholder="Например: коротко, на «вы», без канцелярита" className="mt-1" data-testid="input-style" /></label>}
    <Button size="sm" onClick={loadInbox} disabled={!!busy} data-testid="button-load-inbox">{busy === "inbox" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}{inbox ? "Обновить" : "Разобрать входящие"}</Button>
    {busy === "inbox" && <Rows />}
    {!inbox && busy !== "inbox" && <Empty title="Входящие ещё не разобраны" hint={previewOnly ? "Откройте последние письма из Gmail." : "Ассистент сгруппирует письма по срочности и объяснит почему."} />}
    {inbox && inbox.warnings.map((w, i) => <p key={i} className="text-xs text-amber-600">{w}</p>)}
    {inbox && inbox.items.length === 0 && <Empty title="Inbox Zero" hint={inbox.warnings.some(w=>w.startsWith("Gmail")) ? "Входящие не удалось загрузить." : "В подборке нет писем."} />}
    {inbox && (["reply", "important", "later"] as const).map(p => {
      const items = inbox.items.filter(i => i.priority === p); if (!items.length) return null;
      return <section key={p}><h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{previewOnly ? "Входящие" : PRIO[p]} · {items.length}</h3><div className="space-y-2">
        {items.map(it => { const s = inbox.sources.find(x => x.id === it.sourceId); return <div key={it.sourceId} className="rounded-xl border p-3" data-testid={`card-inbox-${it.sourceId}`}>
          <p className="text-sm font-medium">{s?.title ?? "Письмо"}</p>{s?.from && <p className="text-xs text-muted-foreground">{s.from}</p>}
          <p className="mt-1 text-sm">{it.summary}</p><p className="mt-1 text-xs text-muted-foreground">Почему: {it.reason}</p>
          {s ? <SourceActions s={s} /> : !previewOnly && <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" disabled={!!busy} onClick={() => draft(it.sourceId)}>Черновик ответа</Button>}</div>; })}
      </div></section>;
    })}
  </div>;

  const field = (s: AssistantStep, k: "to" | "start" | "end" | "due", label: string, type = "text") =>
    <label className="block text-xs">{label}<Input type={type} value={s[k]} onChange={e => updStep(s.id, { [k]: e.target.value })} disabled={locked} className="mt-1 h-8" data-testid={`input-step-${k}-${s.id}`} /></label>;
  const autopilotView = <div className="space-y-3">
    <label className="block text-xs font-medium">Что сделать?
      <Textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={3} placeholder="Например: назначь созвон с Мариной в четверг в 15:00 и отправь ей приглашение" className="mt-1" data-testid="input-prompt" /></label>
    <Button size="sm" onClick={makePlan} disabled={!!busy || !prompt.trim()} data-testid="button-make-plan">{busy === "plan" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{wantsGitHub(prompt) ? "GitHub" : "Составить план"}</Button>
    {plan && <div ref={planCard} tabIndex={-1} aria-label="Текущий план" className="space-y-3 rounded-xl border p-3" data-testid="card-plan">
      <Input disabled={locked} value={plan.title} onChange={e => { setPlan({ ...plan, title: e.target.value }); setDirty(true); setConfirmedPreview(null); }} className="font-medium" aria-label="Название плана" data-testid="input-plan-title" />
      {plan.steps.map((s, i) => <div key={s.id} className="space-y-2 rounded-lg bg-muted/40 p-2.5">
        <div className="flex items-center justify-between gap-2 text-xs"><span className="font-semibold">{i + 1}. {KIND[s.kind]}</span><ResultBadge r={plan.results[s.id]} /></div>
        <Input disabled={locked} value={s.title} onChange={e => updStep(s.id, { title: e.target.value })} className="h-8" aria-label="Заголовок шага" data-testid={`input-step-title-${s.id}`} />
        {(s.kind === "email" || s.kind === "event" || s.kind === "task" || s.kind === "reminder") && <Textarea disabled={locked} value={s.body} onChange={e => updStep(s.id, { body: e.target.value })} rows={s.kind === "email" ? 5 : 2} aria-label="Текст" data-testid={`input-step-body-${s.id}`} />}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {s.kind === "email" && field(s, "to", "Кому")}
          {(s.kind === "event" || s.kind === "move_event" || s.kind === "reminder") && <>{field(s, "start", "Начало")}{field(s, "end", "Конец")}</>}
          {(s.kind === "task") && field(s, "due", "Срок")}
        </div>
        {plan.results[s.id]?.error && <p className="text-xs text-destructive">{plan.results[s.id].error}</p>}
        {plan.results[s.id]?.state === "uncertain" && <p className="text-xs text-amber-600">Результат неизвестен. Автоматический повтор отключён, чтобы не создать дубликат. Проверьте в Google вручную.</p>}
      </div>)}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={savePlan} disabled={!hasLocalEdits || locked} data-testid="button-save-plan">{busy === "save" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}{busy === "save" ? "Сохранение…" : hasLocalEdits ? "Сохранить и проверить" : "Сохранено"}</Button>
        <Button ref={reviewButton} size="sm" aria-expanded={confirming} onClick={() => setConfirmedPreview(previewKey)} disabled={!!busy || !canReview} data-testid="button-review-plan">{busy === "execute" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-1 h-4 w-4" />}{busy === "execute" ? "Выполняется…" : hasResults ? "Повторить неудачные" : "Проверить и выполнить"}</Button>
      </div>
      {hasLocalEdits && <p className="text-xs text-muted-foreground">Сохраните план перед выполнением.</p>}
      {plan.reviewed && !previewKey && <p className="text-xs text-muted-foreground">Версия плана не получена. Обновите страницу перед выполнением.</p>}
      {hasResults && <p className="text-xs text-muted-foreground">{allDone ? "Все шаги выполнены." : blocked ? "Есть шаги с неизвестным результатом или в процессе. Повтор заблокирован, проверьте в Google." : "Выполненные шаги будут пропущены, повторятся только неудачные."} Редактирование недоступно после запуска.</p>}
      {confirming && <div className="rounded-lg border-2 border-primary/40 p-3 text-sm" role="region" aria-label="Подтверждение">
        <h3 ref={confirmationHeading} tabIndex={-1} className="font-medium">Будет выполнено в Google:</h3>
        <ul className="mt-1 space-y-2 text-xs">{plan.steps.map((s, i) => { const skip = plan.results[s.id]?.state === "done"; return <li key={s.id} className={skip ? "opacity-50" : ""}>{i + 1}. {KIND[s.kind]}: <b>{s.title}</b>{skip && " (уже выполнено, пропуск)"}
          {s.to && <div>Кому: <b>{s.to}</b></div>}{s.start && <div>Когда: {fmt(s.start)}{s.end && <> – {fmt(s.end)}</>}</div>}{s.due && <div>Срок: {fmt(s.due)}</div>}
          {["email", "event", "task", "reminder"].includes(s.kind) && s.body && <div className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-muted/50 p-2">{s.body}</div>}
          {s.dependsOn.length > 0 && <div className="text-muted-foreground">После шага {s.dependsOn.map(d => plan.steps.findIndex(x => x.id === d) + 1).join(", ")}</div>}</li>; })}</ul>
        <div className="mt-3 flex gap-2"><Button size="sm" onClick={execute} disabled={!!busy} data-testid="button-confirm-execute">{busy === "execute" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Подтверждаю, выполнить</Button>
          <Button size="sm" variant="ghost" onClick={() => { setConfirmedPreview(null); reviewButton.current?.focus(); }}>Отмена</Button></div></div>}
    </div>}
    {status && status.plans.length > 0 && <section><h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">История</h3><div className="space-y-1">
      {status.plans.map(p => { const st = Object.values(p.results).map(r => r.state); const label = !st.length ? "черновик" : st.some(x => x === "failed") ? (st.some(x => x === "done") ? "частично выполнен" : "с ошибками") : st.some(x => x === "uncertain") ? "требует проверки" : st.length === p.steps.length && st.every(x => x === "done") ? "выполнен полностью" : "в процессе";
        return <button key={p.id} aria-current={plan?.id === p.id ? true : undefined} disabled={!!busy} onClick={() => openPlan(p)} className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted/50 ${plan?.id === p.id ? "border-primary/50" : ""}`} data-testid={`button-plan-${p.id}`}>
          <span className="truncate">{p.title}</span><span className="shrink-0 text-xs text-muted-foreground">{label} · {fmt(p.createdAt)}</span></button>; })}</div></section>}
    {status && status.plans.length === 0 && !plan && <Empty title="Планов пока нет" hint="Опишите задачу, и ассистент предложит шаги. Ничего не выполняется без подтверждения." />}
  </div>;

  const flag = (ok: boolean, label: string) => <li className="flex items-center gap-2">{ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <CircleDashed className="h-3.5 w-3.5 text-muted-foreground" />}{label}</li>;
  const settingsView = !status ? (statusErr ? recovery : <Rows />) : <div className="space-y-4">
    {!status.isPro && <div className="rounded-xl border p-3 text-sm">Утренний брифинг доступен в Pro. <Button size="sm" variant="link" onClick={openSub}>Оформить</Button></div>}
    {settings && status.isPro && status.storageReady && <div className="space-y-3 rounded-xl border p-3">
      <label className="flex items-center justify-between text-sm">Ежедневный брифинг<Switch disabled={!settings.enabled && !status.backgroundReady} checked={settings.enabled} onCheckedChange={v => { settingsTouched.current = true; setSettings({ ...settings, enabled: v }); }} data-testid="switch-enabled" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">Время<Input type="time" value={settings.time} onChange={e => { settingsTouched.current = true; setSettings({ ...settings, time: e.target.value }); }} className="mt-1 h-8" data-testid="input-time" /></label>
        <label className="text-xs">Часовой пояс<Input value={settings.timezone} onChange={e => { settingsTouched.current = true; setSettings({ ...settings, timezone: e.target.value }); }} className="mt-1 h-8" data-testid="input-timezone" /></label></div>
      <button className="text-xs text-primary underline" onClick={() => { settingsTouched.current = true; setSettings({ ...settings, timezone: tz() }); }}>Использовать пояс устройства ({tz()})</button>
      <label className="block text-xs">Стиль писем<Textarea value={style} onChange={e => { styleTouched.current = true; setStyle(e.target.value); }} rows={2} className="mt-1" /></label>
      <Button size="sm" onClick={saveSettings} disabled={!!busy || !status.isPro} data-testid="button-save-settings">{busy === "settings" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Сохранить</Button>
    </div>}
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <p className="font-medium">Доставка</p>
      <ul className="space-y-1 text-xs">{flag(status.storageReady, "База данных доступна")}{flag(status.aiConfigured, "ИИ настроен")}{flag(status.oauthConfigured, "Google OAuth настроен")}{flag(status.googleConnected, "Google подключён")}{flag(status.offlineConnected, "Офлайн-доступ Google")}{flag(status.pushConfigured, "Web Push настроен на сервере")}{flag(status.pushSubscribed, "Есть подписанные устройства")}</ul>
      <p className="text-xs" data-testid="status-background">{status.backgroundReady ? (settings?.enabled ? "Серверная доставка включена. Браузер и ОС управляют показом уведомлений." : "Серверная доставка настроена. Включите расписание, чтобы получать брифинг.") : `Фоновая доставка недоступна: ${status.backgroundReason || "не все условия выполнены"}`}</p>
      {status.lastDelivery && <p className="text-xs text-muted-foreground">Последняя доставка: {fmt(status.lastDelivery)}</p>}
      {status.deliveryError && <p className="text-xs text-destructive">Ошибка доставки: {status.deliveryError}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={push} disabled={!!busy || !status.storageReady || !status.pushConfigured || !status.isPro || !pushSupported} data-testid="button-enable-push">{busy === "push" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Bell className="mr-1 h-4 w-4" />}{status.pushSubscribed ? "Подключить это устройство" : "Включить уведомления"}</Button>
        {!pushSupported && <p className="w-full text-xs text-muted-foreground">Этот WebView или браузер не поддерживает Web Push. Ручные режимы помощника остаются доступны.</p>}
        {status.isPro && (status.googleConnected
          ? <Button size="sm" variant="ghost" onClick={disconnect} disabled={!!busy} data-testid="button-disconnect-google">Отключить Google</Button>
          : <Button size="sm" variant="outline" onClick={connectOnline} disabled={!!busy} data-testid="button-connect-google-settings">Подключить Google</Button>)}
        {status.isPro && status.storageReady && !status.offlineConnected && (status.oauthConfigured ? <Button size="sm" variant="outline" onClick={connect} disabled={!!busy}>Разрешить офлайн-доступ</Button> : <span className="text-xs text-muted-foreground">Офлайн-доступ недоступен: OAuth не настроен на сервере.</span>)}
      </div>
    </div>
  </div>;

  return <Dialog open onOpenChange={o => { if (!o) { dismissed.current = true; onClose(); } }}>
    <DialogContent
      onOpenAutoFocus={event => {
        if (activeSection.current) { event.preventDefault(); activeSection.current.focus(); }
      }}
      onCloseAutoFocus={event => {
        if (dismissed.current && returnFocusTo?.isConnected) {
          event.preventDefault();
          returnFocusTo.focus({ preventScroll: true });
        }
      }}
      overlayClassName={nativeLayout ? "z-[119]" : undefined} className={`ig-assistant-panel flex max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 ${nativeLayout ? "z-[120] max-h-[calc(100dvh-var(--apk-safe-top,0px)-var(--apk-safe-bottom,0px)-1rem)]" : ""}`} data-testid="dialog-assistant">
      <div className="border-b px-4 pb-2 pt-4"><DialogTitle className="pe-10 leading-snug">Ассистент</DialogTitle>
        <DialogDescription className="mt-1 pe-8 text-xs leading-relaxed">Действия в Google выполняются только после вашего подтверждения.</DialogDescription>
        <div role="group" aria-label="Разделы ассистента" className="ig-profile-modes mt-3">
          {TABS.map(t => (
            <button key={t.id} ref={tab === t.id ? activeSection : undefined} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}
              data-testid={`tab-${t.id}`}>{t.label}</button>
          ))}
        </div>
      </div>
      <div ref={scrollPane} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" role="region" aria-label={TABS.find(t => t.id === tab)?.label}>
        {actionErr && <Err text={actionErr} />}
        {status && statusErr && <Err text={statusErr} onRetry={loadStatus} />}
        {status?.isPro && status.googleConnected && previewOnly && <p className="text-xs text-muted-foreground">
          Доступен просмотр Google без {status.storageReady ? "анализа ИИ" : "сохранения и фоновых действий"}.
          <Button size="sm" variant="link" onClick={loadStatus}>Обновить статус</Button>
        </p>}
        {oauthLink && <a className="block rounded-xl border p-3 text-sm underline" target="_blank" rel="noopener noreferrer" href={oauthLink}>Продолжить вход в Google в браузере</a>}
        {notice && <p role="status" className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary" data-testid="status-notice">{notice}</p>}
        {tab === "briefing" && gate(briefingView)}
        {tab === "inbox" && gate(inboxView)}
        {tab === "autopilot" && gate(autopilotView)}
        {tab === "settings" && settingsView}
      </div>
    </DialogContent>
  </Dialog>;
}

export default AssistantPanel;
