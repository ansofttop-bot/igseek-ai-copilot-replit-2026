import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowUp, ChevronDown, Plus, Square, UsersRound, X } from "lucide-react";
import { CAST_LIMITS, isCastText, parseCastProposal, type CastPersona, type CastProposal } from "@/lib/cast-contract";
import {
  appendCastReply, CastRequestError, castStorageKey, newCastSession, prepareCastRound, readCastSession,
  requestCastPersona, saveCastSession, validCastSetup, type CastCardContext, type CastSession,
} from "@/lib/cast-client";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { AssistantMarkdown } from "./AssistantMarkdown";
import "./CastCard.css";

export type { CastCardContext } from "@/lib/cast-client";

function localStorageIfAvailable(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; }
  catch { return null; }
}

function sameScope(a: CastCardContext | undefined, b: CastCardContext | undefined): boolean {
  return !!a && !!b && a.ownerId === b.ownerId && a.workspace === b.workspace && (a.scopeId ?? null) === (b.scopeId ?? null);
}

function castError(error: unknown, ru: boolean): string {
  const code = error instanceof CastRequestError ? error.code : "unavailable";
  switch (code) {
    case "auth": case "scope": return ru ? "Для продолжения войдите в тот же аккаунт." : "Sign in to the same account to continue.";
    case "quota": return ru ? "Достигнут лимит запросов. Продолжите позже." : "Your request limit was reached. Try again later.";
    case "cancelled": return ru ? "Остановлено. Полученные ответы сохранены." : "Stopped. Received replies are kept.";
    case "timeout": return ru ? "Участник не успел ответить. Можно повторить запрос." : "A participant timed out. You can retry.";
    case "invalid": return ru ? "Не удалось отправить этот запрос. Проверьте обсуждение." : "This request could not be sent. Check the discussion.";
    default: return ru ? "Не удалось получить ответ участника. Можно повторить запрос." : "A participant could not reply. You can retry.";
  }
}

/** Native buttons remain tappable inside the message long-press surface, unlike
 * the browser's synthesized summary click on mobile. */
function CastFold({ title, children, editable = false }: { title: string; children: ReactNode; editable?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <div className="ig-cast-edit" data-cast-edit={editable ? "" : undefined}>
    <button type="button" className="ig-cast-fold-toggle" data-cast-edit-toggle={editable ? "" : undefined}
      aria-expanded={expanded} aria-controls={id} onClick={e => { e.stopPropagation(); setExpanded(v => !v); }}>
      {title}<ChevronDown size={16} aria-hidden="true"/>
    </button>
    <div id={id} className="ig-cast-edit-body" hidden={!expanded}>{children}</div>
  </div>;
}

export function CastCard({ artifactId, content, ru, context }: {
  artifactId: string; content: string; ru: boolean; context?: CastCardContext;
}) {
  const proposal = useMemo(() => parseCastProposal(content), [content]);
  if (!proposal) return <p className="ig-cast-note" role="status">{ru ? "Не удалось открыть предложение Cast." : "Could not open this Cast proposal."}</p>;
  return <CastRun key={JSON.stringify([artifactId, context?.ownerId, context?.workspace, context?.scopeId, content])}
    artifactId={artifactId} source={content} proposal={proposal} ru={ru} context={context}/>;
}

function CastRun({ artifactId, source, proposal, ru, context }: {
  artifactId: string; source: string; proposal: CastProposal; ru: boolean; context?: CastCardContext;
}) {
  const key = castStorageKey(context, artifactId);
  const [session, setSession] = useState(() => readCastSession(localStorageIfAvailable(), key, source) ?? newCastSession(proposal));
  const sessionRef = useRef(session);
  const contextRef = useRef(context);
  const mounted = useRef(false);
  const active = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const [recipient, setRecipient] = useState("all");
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  // Mobile Chat's surface can retarget the synthesized touch click to the card.
  // Activate an actual, enabled button once on a short stationary primary tap.
  // Ordinary mouse and keyboard events retain their native click behavior.
  const touchPress = useRef<{ button: HTMLButtonElement; id: number; x: number; y: number; at: number } | null>(null);
  const completedTouch = useRef<{ button: HTMLButtonElement; at: number } | null>(null);
  function cardButton(target: EventTarget | null): HTMLButtonElement | null {
    return target instanceof Element ? target.closest<HTMLButtonElement>("button:not([disabled])") : null;
  }
  function pointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (e.pointerType !== "touch" || !e.isPrimary || e.button !== 0) return;
    const button = cardButton(e.target);
    touchPress.current = button && e.currentTarget.contains(button) ?
      { button, id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() } : null;
  }
  function pointerMove(e: ReactPointerEvent<HTMLElement>) {
    const press = touchPress.current;
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) touchPress.current = null;
  }
  function pointerUp(e: ReactPointerEvent<HTMLElement>) {
    if (e.pointerType !== "touch" || !e.isPrimary) return;
    const press = touchPress.current;
    touchPress.current = null;
    if (!press || press.id !== e.pointerId || performance.now() - press.at > 700 ||
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10 ||
      cardButton(e.target) !== press.button || !e.currentTarget.contains(press.button) || press.button.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    completedTouch.current = { button: press.button, at: performance.now() };
    press.button.click();
  }
  function suppressDuplicateTouch(e: ReactMouseEvent<HTMLElement>) {
    const prior = completedTouch.current;
    if (!prior || performance.now() - prior.at > 700 || cardButton(e.target) !== prior.button) return;
    const native = e.nativeEvent;
    if (!native.isTrusted || e.detail === 0 || ("pointerType" in native && native.pointerType !== "touch")) return;
    completedTouch.current = null;
    e.preventDefault();
    e.stopPropagation();
  }
  contextRef.current = context;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort(); };
  }, []);
  useEffect(() => {
    if (followLatest.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [session.history.length, current]);

  function update(next: CastSession) {
    sessionRef.current = next;
    if (!mounted.current) return;
    setSession(next);
    if (key && validCastSetup(next)) setStorageFailed(!saveCastSession(localStorageIfAvailable(), key, source, next));
  }

  async function runPending(pendingSession: CastSession, captured: CastCardContext) {
    if (active.current || !captured.ownerId) return;
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setError("");
    const inScope = () => mounted.current && sameScope(contextRef.current, captured);
    let next = pendingSession;
    try {
      while (next.pending.length && inScope() && !controller.signal.aborted) {
        const persona = next.personas.find(p => p.id === next.pending[0]);
        if (!persona) throw new CastRequestError("invalid");
        setCurrent(persona.id);
        const reply = await requestCastPersona({
          context: captured, session: next, persona,
          proof: captured.freeBasic ? null : getStoredSubscriptionProof(captured.ownerId),
          signal: controller.signal, inScope,
        });
        if (!inScope() || controller.signal.aborted) throw new CastRequestError("cancelled");
        const updated = appendCastReply(next, reply);
        if (!updated) throw new CastRequestError("unavailable");
        next = updated;
        update(next);
      }
      if (controller.signal.aborted) throw new CastRequestError("cancelled");
    } catch (issue) {
      if (inScope()) setError(castError(issue, ru));
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (inScope()) { setRunning(false); setCurrent(null); }
      }
    }
  }

  function signedContext(): CastCardContext | null {
    if (context?.ownerId) return { ...context };
    if (context) context.onRequireAuth?.();
    setError(ru ? "Войдите в аккаунт, чтобы начать обсуждение." : "Sign in to start the discussion.");
    return null;
  }

  function begin() {
    if (active.current || sessionRef.current.rounds) return;
    const selected = signedContext();
    if (!selected) return;
    const base = { ...sessionRef.current, topic: sessionRef.current.topic.trim(),
      personas: sessionRef.current.personas.map(p => ({ ...p, name: p.name.trim(), role: p.role.trim() })) };
    const next = prepareCastRound(base, base.topic, base.personas.map(p => p.id));
    if (!next) return;
    followLatest.current = true;
    update(next);
    void runPending(next, selected);
  }

  function send() {
    if (active.current || sessionRef.current.pending.length) return;
    const selected = signedContext();
    if (!selected) return;
    const ids = recipient === "all" ? sessionRef.current.personas.map(p => p.id) : [recipient];
    const next = prepareCastRound(sessionRef.current, draft, ids);
    if (!next) return;
    followLatest.current = true;
    setDraft("");
    update(next);
    void runPending(next, selected);
  }

  function retry() {
    if (active.current || !sessionRef.current.pending.length) return;
    const selected = signedContext();
    if (selected) void runPending(sessionRef.current, selected);
  }

  function editPersona(id: string, field: "name" | "role", value: string) {
    if (sessionRef.current.rounds) return;
    const next = { ...sessionRef.current, personas: sessionRef.current.personas.map(p => p.id === id ? { ...p, [field]: value } : p) };
    update(next);
  }
  function addPersona() {
    const base = sessionRef.current;
    if (base.rounds || base.personas.length >= CAST_LIMITS.maxPersonas) return;
    let suffix = base.personas.length + 1;
    const makeName = () => ru ? `Участник ${suffix}` : `Participant ${suffix}`;
    while (base.personas.some(p => p.name.trim().toLocaleLowerCase() === makeName().toLocaleLowerCase())) suffix++;
    let id = "person_" + Date.now().toString(36) + "_" + suffix;
    while (base.personas.some(p => p.id === id)) id += "_";
    const p: CastPersona = { id, name: makeName(), role: ru ? "Независимая точка зрения" : "Independent perspective" };
    update({ ...base, personas: [...base.personas, p] });
  }
  function removePersona(id: string) {
    const base = sessionRef.current;
    if (base.rounds || base.personas.length <= CAST_LIMITS.minPersonas) return;
    update({ ...base, personas: base.personas.filter(p => p.id !== id) });
  }

  const pendingNames = session.pending.map(id => session.personas.find(p => p.id === id)?.name).filter(Boolean);
  const currentName = session.personas.find(p => p.id === current)?.name;
  const valid = validCastSetup(session);
  const exhausted = session.rounds >= CAST_LIMITS.maxRounds;
  const recipientName = session.personas.find(p => p.id === recipient)?.name;
  return <section className="ig-cast-card" data-cast-card data-no-longpress="" aria-label="Cast"
    onPointerDownCapture={pointerDown} onPointerMoveCapture={pointerMove} onPointerUpCapture={pointerUp}
    onPointerCancelCapture={e => { if (touchPress.current?.id === e.pointerId) touchPress.current = null; }} onClickCapture={suppressDuplicateTouch}>
    <header className="ig-cast-header">
      <span className="ig-cast-header-title"><UsersRound size={17} aria-hidden="true"/> Cast</span>
      <span className="ig-cast-meta">{session.rounds ? (ru ? `Раунд ${session.rounds}/${CAST_LIMITS.maxRounds}` : `Round ${session.rounds}/${CAST_LIMITS.maxRounds}`) : (ru ? (proposal.suggested ? "Предложение" : "Групповое обсуждение") : (proposal.suggested ? "Suggestion" : "Group discussion"))}</span>
    </header>
    <p className="ig-cast-topic">{session.topic}</p>
    {!session.rounds ? <>
      <div className="ig-cast-people" aria-label={ru ? "Участники" : "Participants"}>
        {session.personas.map(p => <div key={p.id} className="ig-cast-person">
          <span className="ig-cast-initial" aria-hidden="true">{Array.from(p.name.trim())[0]?.toLocaleUpperCase() || "?"}</span>
          <div><strong>{p.name || (ru ? "Без имени" : "Unnamed")}</strong><p>{p.role}</p></div>
        </div>)}
      </div>
      {!!context && <CastFold editable title={ru ? "Настроить тему и участников" : "Edit topic and participants"}>
        <label className="ig-cast-label">{ru ? "Тема" : "Topic"}
          <textarea data-cast-topic value={session.topic} maxLength={CAST_LIMITS.topic} rows={2}
            onChange={e => update({ ...sessionRef.current, topic: e.target.value })}/>
        </label>
        {session.personas.map((p, index) => <fieldset key={p.id}>
          <legend>{ru ? `Участник ${index + 1}` : `Participant ${index + 1}`}</legend>
          <label className="ig-cast-label">{ru ? "Имя" : "Name"}
            <input data-cast-name value={p.name} maxLength={CAST_LIMITS.name} onChange={e => editPersona(p.id, "name", e.target.value)}/>
          </label>
          <label className="ig-cast-label">{ru ? "Роль и характер" : "Role and personality"}
            <textarea data-cast-role value={p.role} maxLength={CAST_LIMITS.role} rows={2} onChange={e => editPersona(p.id, "role", e.target.value)}/>
          </label>
          <button type="button" className="ig-cast-button ig-cast-quiet" data-cast-remove disabled={session.personas.length <= CAST_LIMITS.minPersonas} onClick={() => removePersona(p.id)}>
            <X size={15} aria-hidden="true"/>{ru ? "Удалить участника" : "Remove participant"}
          </button>
        </fieldset>)}
        <button type="button" className="ig-cast-button ig-cast-quiet" data-cast-add disabled={session.personas.length >= CAST_LIMITS.maxPersonas} onClick={addPersona}>
          <Plus size={16} aria-hidden="true"/>{ru ? "Добавить участника" : "Add participant"}
        </button>
      </CastFold>}
      <p className="ig-cast-note">{ru
        ? `Каждый участник ответит отдельно с помощью выбранной модели по вашему тарифу. До ${CAST_LIMITS.maxRounds} раундов.`
        : `Each participant replies separately using your selected model and plan. Up to ${CAST_LIMITS.maxRounds} rounds.`}</p>
      {!valid && <p className="ig-cast-note" role="status">{ru ? "Укажите тему, непустые роли и разные имена." : "Enter a topic, nonempty roles and unique names."}</p>}
      <button type="button" className="ig-cast-button ig-cast-primary" data-cast-start disabled={!context || !valid} onClick={begin}>
        {ru ? (context?.ownerId ? "Начать обсуждение" : "Войти и начать") : (context?.ownerId ? "Start discussion" : "Sign in and start")}
      </button>
      {!context && <p className="ig-cast-note">{ru ? "Откройте Cast в чате или ассистенте, чтобы начать." : "Open Cast in Chat or Assistant to start."}</p>}
    </> : <>
      <CastFold key="participants" title={ru ? `Участники · ${session.personas.length}` : `Participants · ${session.personas.length}`}>
        <div className="ig-cast-people">
          {session.personas.map(p => <div className="ig-cast-person" key={p.id}><span className="ig-cast-initial" aria-hidden="true">{Array.from(p.name)[0]?.toLocaleUpperCase()}</span><div><strong>{p.name}</strong><p>{p.role}</p></div></div>)}
        </div>
      </CastFold>
      <div className="ig-cast-history" data-cast-history role="log" aria-live="polite" aria-label={ru ? "Обсуждение" : "Discussion"} tabIndex={0} ref={log}
        onScroll={e => { const el = e.currentTarget; followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
        {session.history.map((m, i) => <article key={`${m.round}-${m.speaker}-${m.speaker === "persona" ? m.personaId : i}`} className={`ig-cast-msg ig-cast-msg-${m.speaker}`} data-cast-message={m.speaker} data-persona-id={m.speaker === "persona" ? m.personaId : undefined}>
          <div className="ig-cast-msg-heading"><strong>{m.speaker === "user" ? (ru ? "Вы" : "You") : m.name}</strong>
            {m.speaker === "persona" && <span>{session.personas.find(p => p.id === m.personaId)?.role}</span>}</div>
          {m.speaker === "persona" ? <AssistantMarkdown content={m.content}/> : <p className="ig-cast-user-text">{m.content}</p>}
        </article>)}
      </div>
      {running && <div className="ig-cast-row">
        <p className="ig-cast-note" role="status">{currentName ? (ru ? `${currentName} отвечает…` : `${currentName} is replying…`) : (ru ? "Ожидаем ответ…" : "Waiting for a reply…")}</p>
        <button type="button" className="ig-cast-button ig-cast-quiet" data-cast-stop onClick={() => active.current?.abort()}><Square size={13} aria-hidden="true"/>{ru ? "Остановить" : "Stop"}</button>
      </div>}
      {!running && !!session.pending.length && <div className="ig-cast-pending">
        <p className="ig-cast-note">{ru ? "Не получены ответы:" : "Replies not received:"} {pendingNames.join(", ")}</p>
        <div className="ig-cast-row">
          <button type="button" className="ig-cast-button" data-cast-retry disabled={!context} onClick={retry}>{ru ? "Повторить" : "Retry"}</button>
          <button type="button" className="ig-cast-button ig-cast-quiet" data-cast-skip onClick={() => { update({ ...sessionRef.current, pending: [] }); setError(""); }}>{ru ? "Пропустить" : "Skip"}</button>
        </div>
      </div>}
      {exhausted && !session.pending.length ? <p className="ig-cast-note">{ru ? "Лимит раундов достигнут. Попросите создать новый Cast для продолжения." : "Round limit reached. Ask to create a new Cast to continue."}</p> : <>
        <label className="ig-cast-label">{ru ? "Кому отправить" : "Reply to"}
          <select data-cast-recipient value={recipient} onChange={e => setRecipient(e.target.value)} disabled={running || !!session.pending.length || exhausted}>
            <option value="all">{ru ? "Всем" : "Everyone"}</option>
            {session.personas.map(p => <option value={p.id} key={p.id}>@{p.name}</option>)}
          </select>
        </label>
        <div className="ig-cast-input-row">
          <textarea data-cast-input aria-label={ru ? "Сообщение участникам Cast" : "Message Cast participants"} placeholder={ru ? "Продолжить обсуждение…" : "Continue the discussion…"} value={draft} maxLength={CAST_LIMITS.historyText} rows={2}
            disabled={running || !!session.pending.length || exhausted} onChange={e => setDraft(e.target.value)}/>
          <button type="button" className="ig-cast-button ig-cast-primary ig-cast-send" data-cast-send aria-label={ru ? "Отправить в Cast" : "Send to Cast"} disabled={!context || running || !!session.pending.length || exhausted || !isCastText(draft.trim(), CAST_LIMITS.historyText)} onClick={send}><ArrowUp size={19} aria-hidden="true"/></button>
        </div>
        {!running && !session.pending.length && <p className="ig-cast-note">{ru ? (recipientName ? `Ответит ${recipientName}` : `Ответят ${session.personas.length} участника`) : (recipientName ? `${recipientName} will reply` : `${session.personas.length} participants will reply`)}</p>}
      </>}
    </>}
    {error && <p className="ig-cast-note ig-cast-error" role="alert">{error}</p>}
    {session.rounds > 0 && <p className="ig-cast-note">{storageFailed ? (ru ? "История временно доступна только в этой вкладке." : "History is temporarily available only in this tab.") : (ru ? "История Cast хранится на этом устройстве." : "Cast history is stored on this device.")}</p>}
  </section>;
}
