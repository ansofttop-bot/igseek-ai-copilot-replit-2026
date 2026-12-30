import {PublicCreatorProfile} from "@/components/creator/CreatorProfile";
import {OriginBadge,PublicOriginProfile} from "@/components/owner/OriginProfile";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Check, Code2, Flag, Globe2, Image as ImageIcon, Loader2, MessageSquare, Plus, RefreshCw, ShieldCheck, Trash2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { SpaceKind } from "@/lib/space-contract";
import {
  deleteSpacePost, getSpacePost, isSpaceRasterDataUrl, listSpace, moderateSpacePost, publishSpace,
  acquireSpace,reportSpacePost, SpaceRequestError, validateSpaceDraft,
  type MarketSimilarity,type SpacePost,type SpaceSummary,type SpacePublicationDraft, type SpaceReportReason, type SpaceTokenProvider,
} from "@/lib/space-client";
import {MarketFields,OfferInfo,ReviewEvidence,Similarities,marketDefault,money,type ImportSpaceChat} from "./SpaceMarket";
import {SnapshotPreview} from "./SpaceSnapshot";
import {SpaceLibrary} from "./SpaceLibrary";
import "./space.css";

export type { SpacePublicationDraft } from "@/lib/space-client";

export interface SpaceViewProps {
  getToken: SpaceTokenProvider;
  isGuest: boolean;
  /** Optional account key used only to invalidate the feed on an account change. */
  accountId?: string | null;
  draft?: SpacePublicationDraft | null;
  onClearDraft: () => void;
  onRequestAuth?: () => void;
  lang?: string;
  onImportChat?:ImportSpaceChat;
}

type Filter = "all" | SpaceKind;
type Scope = "feed" | "mine" | "review" | "library";
type Translate = (ru: string, en: string) => string;

const FILTERS: Filter[] = ["all", "chat", "app", "image"];
const REPORT_REASONS: SpaceReportReason[] = ["authorship","appeal","privacy", "harm", "spam", "other"];

function kindLabel(kind: Filter, t: Translate): string {
  return kind === "all" ? t("Все", "All") : kind === "chat" ? t("Чаты", "Chats")
    : kind === "app" ? t("Engine", "Engine") : t("Изображения", "Images");
}
function itemLabel(kind: SpaceKind, t: Translate): string {
  return kind === "chat" ? t("Чат", "Chat") : kind === "app" ? t("Приложение", "App") : t("Изображение", "Image");
}
function statusLabel(status: SpacePost["status"], t: Translate): string {
  return status === "public" ? t("Публично", "Public") : status === "pending" ? t("На проверке", "Pending review") : t("Скрыто", "Hidden");
}
function formatDate(createdAt: string | number, ru: boolean): string {
  const date = new Date(createdAt);
  return Number.isNaN(date.valueOf()) ? "" : new Intl.DateTimeFormat(ru ? "ru-RU" : "en", {day: "numeric", month: "short", year: "numeric"}).format(date);
}
function KindIcon({kind, size=20}: {kind: SpaceKind; size?: number}) {
  const Icon = kind === "chat" ? MessageSquare : kind === "app" ? Code2 : ImageIcon;
  return <Icon size={size} aria-hidden="true"/>;
}

function errorMessage(error: unknown, t: Translate, write = false): string {
  const status = error instanceof SpaceRequestError ? error.status : 0;
  if (status === 401 || status === 403) return t("Войдите в аккаунт или проверьте права доступа.", "Sign in or check your access.");
  if(error instanceof SpaceRequestError){
    const labels:Record<string,[string,string]>={
      already_owned:["Эта работа уже в разделе «Мои копии».","You already have this item in My copies."],
      rights_limit:["Указанные лимиты превышают права полученной копии.","These limits exceed the rights of your copy."],
      price_floor:["Цена не может быть ниже цены приобретения. Используйте ту же валюту.","Use the same currency and a price at least as high as your purchase price."],
      origin_required:["Эта работа похожа на уже полученную копию. Опубликуйте версию из «Мои копии» или обратитесь к модератору.","Publish this version from My copies to credit the source, or ask a moderator."],
      holder_limit:["Достигнут предел владельцев исходной работы. Получить часть прав сейчас нельзя.","The original holder limit was reached; a partial transfer is unavailable."],
      sold_out:["Доступные копии закончились.","No more copies are available."],
      checkout_unavailable:["Оплата пока не подключена. Деньги не списаны.","Checkout is not connected. You have not been charged."]};
    const msg=error.code&&labels[error.code];if(msg)return t(msg[0],msg[1]);
  }
  if (status === 409) return t("Предложение изменилось или лимит исчерпан. Обновите Space и проверьте свои копии.", "This offer changed or reached its limit. Refresh Space and check your copies.");
  if (status === 402) return t("Оплата недоступна. Деньги не списаны.", "Paid checkout is unavailable. You have not been charged.");
  if (status === 404) return t("Публикация недоступна или уже удалена.", "This publication is no longer available.");
  if (status === 429) return t("Слишком много запросов. Попробуйте чуть позже.", "Too many requests. Try again shortly.");
  if (status === 400 || status === 413 || status === 422) return t("Не удалось принять содержимое. Проверьте объём, формат и отсутствие личных данных.", "The content could not be accepted. Check its size, format and private information.");
  if (status === 503) return t("Space временно недоступен. Публичное хранилище не отвечает.", "Space is temporarily unavailable. The public storage is not responding.");
  return write
    ? t("Операция не подтверждена сервером. Обновите список перед повторной попыткой.", "The server did not confirm the action. Refresh the list before trying again.")
    : t("Не удалось загрузить Space. Попробуйте ещё раз.", "Could not load Space. Try again.");
}

function State({kind, title, action, actionLabel}: {kind: "loading" | "empty" | "error"; title: string; action?: () => void; actionLabel?: string}) {
  return <div className={"ig-space-state ig-space-state--" + kind} role={kind === "error" ? "alert" : "status"} aria-busy={kind === "loading"}>
    {kind === "loading" ? <Loader2 className="ig-space-spinner" size={23} aria-hidden="true"/> : <Globe2 size={26} aria-hidden="true"/>}
    <p>{title}</p>
    {action && <button type="button" className="ig-space-button" onClick={action}>{actionLabel}</button>}
  </div>;
}

function ImageThumbnail({id, getReadToken}: {id: string; getReadToken: () => Promise<string | null | undefined>}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, {rootMargin: "40px", threshold: .12});
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    void getReadToken().then(token => getSpacePost(id, token, controller.signal)).then(post => {
      if (!controller.signal.aborted && post.snapshot?.kind === "image" && isSpaceRasterDataUrl(post.snapshot.dataUrl)) setSource(post.snapshot.dataUrl);
    }).catch(() => { /* Keep the type icon if a public image disappears. */ });
    return () => controller.abort();
  }, [visible, id, getReadToken]);
  return <div className="ig-space-card-image" ref={ref} aria-hidden="true">
    {source ? <img src={source} alt="" draggable={false}/> : <ImageIcon size={30}/>}
  </div>;
}

function SpaceCard({post, t, ru, onOpen, getReadToken}: {
  post: SpaceSummary; t: Translate; ru: boolean; onOpen: () => void;
  getReadToken: () => Promise<string | null | undefined>;
}) {
  return <button type="button" className="ig-space-card" data-space-card={post.id} onClick={onOpen}>
    {post.kind === "image" && !post.offer && <ImageThumbnail id={post.id} getReadToken={getReadToken}/>}
    <div className="ig-space-card-body">
      <div className="ig-space-card-meta">
        <span className="ig-space-kind"><KindIcon kind={post.kind} size={15}/>{itemLabel(post.kind, t)}</span>
        {post.status !== "public" && <span className="ig-space-status">{statusLabel(post.status, t)}</span>}
        {post.offer&&<span className="ig-space-status">{money(post.offer.priceMinor,post.offer.currency,t)}</span>}
        <ArrowUpRight size={17} className="ig-space-card-arrow" aria-hidden="true"/>
      </div>
      <h3>{post.title}</h3>
      {(post.description || (!post.offer && post.excerpt)) && <p className="ig-space-card-excerpt">{post.description || (!post.offer && post.excerpt)}</p>}
      <div className="ig-space-card-byline"><span>{post.authorName}{(post as SpaceSummary&{origin?:true}).origin===true?<OriginBadge/>:post.creator&&<ShieldCheck className="inline-block ms-1" size={15} aria-label={t("Создатель IGseek","IGseek creator")}/>}</span><span>{formatDate(post.createdAt, ru)}</span></div>
    </div>
  </button>;
}

function PrivateDraft({draft, isGuest, t, busy, error, onRequestAuth, onCancel, onSubmit}: {
  draft: SpacePublicationDraft; isGuest: boolean; t: Translate; busy: boolean; error: string | null;
  onRequestAuth?: () => void; onCancel: () => void; onSubmit: (draft: SpacePublicationDraft) => void;
}) {
  const [value, setValue] = useState<SpacePublicationDraft>(() => ({...draft, offer:draft.offer||marketDefault(), authorName: draft.authorName && !/@/.test(draft.authorName) ? draft.authorName : ""}));
  const [confirmed, setConfirmed] = useState(false);
  function change(patch: Partial<SpacePublicationDraft>) {
    setValue(previous => ({...previous, ...patch}));
    setConfirmed(false);
  }
  const valid = validateSpaceDraft(value) && (!value.offer?.priceMinor || !!value.offer.currency);
  return <form data-space-draft onSubmit={event => {
    event.preventDefault();
    if (!busy && !isGuest && confirmed && valid) onSubmit(value);
  }} className="ig-space-draft">
    <div className="ig-space-privacy-banner">
      <Globe2 size={19} aria-hidden="true"/>
      <div><strong>{t("Что публикуется", "What is published")}</strong><p>{t("После одобрения название, описание, условия и ваш публичный ник увидят посетители Space. Полный снимок получат только приобретатели. Скрытые сообщения, вложения и настройки в него не входят. Проверьте, чтобы в видимом тексте и коде не было личных данных, ключей и чужой конфиденциальной информации.", "After approval, your title, description, terms and public nickname will appear in Space. Only acquirers receive the complete snapshot. Hidden messages, attachments and settings are not included. Check the visible text and code for personal information, credentials and confidential material.")}</p></div>
    </div>
    <label className="ig-space-field">{t("Название", "Title")}
      <input data-space-draft-title value={value.title} onChange={event => change({title: event.target.value})} maxLength={120} required disabled={busy}/>
      <small>{value.title.length}/120</small>
    </label>
    <label className="ig-space-field">{t("Описание (необязательно)", "Description (optional)")}
      <textarea value={value.description || ""} onChange={event => change({description: event.target.value})} maxLength={500} rows={2} disabled={busy}/>
      <small>{(value.description || "").length}/500</small>
    </label>
    <label className="ig-space-field">{t("Публичный ник (необязательно)", "Public display name (optional)")}
      <input value={value.authorName || ""} onChange={event => change({authorName: event.target.value})} maxLength={48} disabled={busy} placeholder={t("Автор Space", "Space author")}/>
    </label>
    <MarketFields value={value.offer||marketDefault()} change={offer=>change({offer})} t={t} busy={busy} resale={!!value.sourceCopyId}/>
    <div className="ig-space-preview-label"><KindIcon kind={value.snapshot.kind} size={17}/><strong>{t("Содержимое передаваемой копии", "Contents of the distributed copy")}</strong></div>
    {value.snapshot.kind === "chat" && <p className="ig-space-muted">{t("Можно убрать сообщения из снимка. Исходный чат не изменится.", "You can exclude messages from this snapshot. Your original chat stays unchanged.")}</p>}
    {value.snapshot.kind === "app" && <p className="ig-space-muted">{t("Получатель сможет прочитать весь HTML-код. Откройте «Исходный код» ниже и проверьте его перед подтверждением.", "The recipient will be able to read all of the HTML source. Open Source code below and review it before confirming.")}</p>}
    <SnapshotPreview snapshot={value.snapshot} title={value.title} t={t}
      onRemoveMessage={!busy && value.snapshot.kind === "chat" ? index => {
        if (value.snapshot.kind === "chat" && value.snapshot.messages.length > 1) change({snapshot: {...value.snapshot, messages: value.snapshot.messages.filter((_, i) => i !== index)}});
      } : undefined}/>
    {!valid && <p className="ig-space-muted" role="status">{t("Проверьте название, формат и допустимый объём снимка.", "Check the title, format and snapshot size.")}</p>}
    <label className="ig-space-consent"><input type="checkbox" data-space-draft-consent checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy || isGuest}/>
      <span>{t("Я проверил содержимое, согласен передавать снимок на указанных условиях и имею право его публиковать.", "I reviewed the content, consent to sharing it under the specified terms, and have the right to publish it.")}</span>
    </label>
    {error && <p role="alert" className="ig-space-error">{error}</p>}
    {isGuest && <p className="ig-space-muted">{t("Для отправки публикации войдите в аккаунт.", "Sign in to submit a publication.")}</p>}
    <div className="ig-space-actions ig-space-draft-actions">
      <button type="button" className="ig-space-button" data-space-cancel onClick={onCancel} disabled={busy}>{t("Отмена", "Cancel")}</button>
      {isGuest
        ? <button type="button" className="ig-space-button ig-space-button--primary" onClick={onRequestAuth} disabled={!onRequestAuth}>{t("Войти", "Sign in")}</button>
        : <button type="submit" className="ig-space-button ig-space-button--primary" data-space-publish disabled={busy || !confirmed || !valid}>
          {busy ? <Loader2 size={16} className="ig-space-spinner" aria-hidden="true"/> : <Globe2 size={16} aria-hidden="true"/>}{t("Отправить на публикацию", "Submit publication")}
        </button>}
    </div>
  </form>;
}

function reportLabel(reason: SpaceReportReason, t: Translate): string {
  if(reason==="authorship")return t("Авторство или условия распространения","Attribution or distribution terms");
  if(reason==="appeal")return t("Не согласен с результатом проверки","Dispute review result");
  if (reason === "privacy") return t("Личные данные", "Private information");
  if (reason === "harm") return t("Опасное содержимое", "Harmful content");
  if (reason === "spam") return t("Спам", "Spam");
  return t("Другое", "Other");
}

function PostDetails({post, isGuest, canModerate, busy, error, t, ru, onRequestAuth, onDelete, onReport, onModerate,onAcquire,getReadToken,inReview}: {
  post: SpacePost; isGuest: boolean; canModerate: boolean; busy: boolean; error: string | null; t: Translate; ru: boolean;
  onRequestAuth?: () => void; onDelete: () => void; onReport: (reason: SpaceReportReason,evidence?:string) => void; onAcquire:(n:number)=>void; getReadToken:SpaceTokenProvider;
  inReview:boolean; onModerate: (decision: "approve"|"hide"|"reject") => void;
}) {
  const [action, setAction] = useState<"acquire"|"report" | "delete" | "approve" | "hide" | "reject" | null>(null);
  const [reason, setReason] = useState<SpaceReportReason>("privacy");
  const [evidence,setEvidence]=useState(""),[quantity,setQuantity]=useState(1);
  useEffect(() => { setAction(null); setReason("privacy");setEvidence("");setQuantity(1); }, [post.id, post.status]);
  const [personal,setPersonal]=useState<MarketSimilarity[]|undefined>(),[checking,setChecking]=useState(false),[unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    // Fetch the buyer-private comparison only when acquiring; browsing the
    // public catalogue should not scan a library or consume its check budget.
    if(action!=="acquire"||isGuest){setChecking(false);return}
    const abort=new AbortController();setChecking(true);setUnavailable(false);
    void getReadToken().then(token=>{if(!token) throw new SpaceRequestError(401);return getSpacePost(post.id,token,abort.signal,true)}).then(data=>{
      if(!abort.signal.aborted)setPersonal(data.similarities||[]);
    }).catch(()=>{if(!abort.signal.aborted)setUnavailable(true)}).finally(()=>{if(!abort.signal.aborted)setChecking(false)});
    return()=>abort.abort();
  },[action,post.id,isGuest,getReadToken]);
  return <div className="ig-space-detail-content">
    <div className="ig-space-detail-meta"><span className="ig-space-kind"><KindIcon kind={post.kind} size={16}/>{itemLabel(post.kind, t)}</span><span className="ig-space-status">{statusLabel(post.status, t)}</span></div>
    <p className="ig-space-detail-byline">{post.authorName}{(post as SpaceSummary&{origin?:true}).origin===true?<OriginBadge/>:post.creator&&<ShieldCheck className="inline-block ms-1" size={15} aria-label={t("Создатель IGseek","IGseek creator")}/>} · {formatDate(post.createdAt, ru)}</p>
    {post.description && <p className="ig-space-detail-description">{post.description}</p>}
    {post.status !== "public" && <p className="ig-space-notice">{t("Этот снимок пока не виден в публичной ленте.", "This snapshot is not visible in the public feed.")}</p>}
    {post.offer&&<OfferInfo offer={post.offer} t={t}/>}
    <Similarities items={personal??post.similarities} t={t}/>
    {canModerate&&!isGuest&&<ReviewEvidence id={post.id} token={getReadToken} t={t}/>}
    {post.snapshot&&<SnapshotPreview snapshot={post.snapshot} title={post.title} t={t}/>}
    {post.offer&&!post.mine&&post.status==="public"&&!post.offer.soldOut&&post.offer.priceMinor===0&&<button type="button" className="ig-space-button ig-space-button--primary" data-space-acquire disabled={busy||(isGuest&&!onRequestAuth)} onClick={()=>isGuest?onRequestAuth?.():setAction("acquire")}>{t("Получить копию","Get a copy")}</button>}
    {error && <p role="alert" className="ig-space-error">{error}</p>}
    <div className="ig-space-actions">
      {post.snapshot?.kind === "image" && isSpaceRasterDataUrl(post.snapshot.dataUrl) &&
        <a className="ig-space-button" href={post.snapshot.dataUrl} download={"igseek-space." + (post.snapshot.dataUrl.startsWith("data:image/png") ? "png" : post.snapshot.dataUrl.startsWith("data:image/webp") ? "webp" : "jpg")}><ArrowDownToLine size={16} aria-hidden="true"/>{t("Скачать", "Download")}</a>}
      {post.mine && !isGuest && <button type="button" data-space-delete className="ig-space-button ig-space-button--danger" disabled={busy} onClick={() => setAction("delete")}><Trash2 size={16} aria-hidden="true"/>{t("Удалить", "Delete")}</button>}
      {(post.mine || post.status === "public") && <button type="button" data-space-report className="ig-space-button" disabled={busy || (isGuest && !onRequestAuth)} onClick={() => {if(isGuest)onRequestAuth?.();else {if(post.mine)setReason("appeal");setAction("report")}}}><Flag size={16} aria-hidden="true"/>{t("Пожаловаться", "Report")}</button>}
      {canModerate && !isGuest && [
        ...(post.status === "public" ? inReview?["approve","hide"] as const:["hide"] as const : ["approve"] as const),
        "reject" as const,
      ].map(decision => <button key={decision} type="button" className="ig-space-button" data-space-moderate={decision} disabled={busy} onClick={() => setAction(decision)}>{decision === "approve" ? post.status==="public"?t("Оставить опубликованным","Keep published"):t("Одобрить", "Approve") : decision === "hide" ? t("Скрыть", "Hide") : t("Отклонить", "Reject")}</button>)}
    </div>
    {action && <div className="ig-space-confirm" role="group" aria-label={t("Подтверждение действия", "Confirm action")}>
      {action === "acquire" && post.offer ? <><strong>{t("Получить независимую копию на условиях автора?","Get an independent copy under the author’s terms?")}</strong><p>{t("Изменения оригинала не затронут вашу версию.","Later edits to the original will not affect your version.")}</p>
          {checking&&<p role="status">{t("Проверяем возможное сходство…","Checking for similarities…")}</p>}
          {unavailable&&<p role="status">{t("Сравнение с вашей библиотекой пока недоступно. Это не подтверждает оригинальность.","Your library comparison is unavailable. This does not establish originality.")}</p>}
          <label className="ig-space-field">{t("Число копий","Number of copies")}<input type="number" min={1} max={post.offer.remaining} value={quantity||""} onChange={e=>setQuantity(Number(e.target.value))}/></label></>: action === "report" ? <><label className="ig-space-field">{t("Причина жалобы", "Report reason")}
        <select data-space-report-reason value={reason} onChange={event => setReason(event.target.value as SpaceReportReason)} disabled={busy}>
          {REPORT_REASONS.filter(item=>!post.mine||item==="appeal"||item==="authorship").map(item => <option key={item} value={item}>{reportLabel(item, t)}</option>)}
        </select>
      </label><label className="ig-space-field">{t("Пояснение или ссылка на доказательство","Explanation or evidence link")}<textarea maxLength={1500} value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder={t("Опишите обстоятельства для модератора","Describe the circumstances for the moderator")}/></label>
      <p className="ig-space-muted">{t("Сходство или утечка сами по себе не доказывают нарушение. Обстоятельства проверит человек.","A resemblance or leak is not proof of wrongdoing. A human moderator reviews the circumstances.")}</p></> : <strong>{action === "delete" ? t("Удалить публикацию из Space? Исходный чат или проект останется у вас.", "Remove this publication from Space? Your original chat or project stays intact.") :
        action === "approve" ? post.status==="public"?t("Закрыть обращение и оставить публикацию доступной?","Close this case and keep the post published?"):t("Сделать снимок общедоступным?", "Make this snapshot public?") : action === "hide" ? t("Скрыть снимок из публичной ленты?", "Hide this snapshot from the public feed?") : t("Отклонить публикацию?", "Reject this publication?")}</strong>}
      <div className="ig-space-actions">
        <button type="button" className="ig-space-button" disabled={busy} onClick={() => setAction(null)}>{t("Отмена", "Cancel")}</button>
        <button type="button" className={"ig-space-button " + (action === "delete" || action === "reject" ? "ig-space-button--danger" : "ig-space-button--primary")}
          data-space-report-confirm={action === "report" ? "" : undefined} data-space-delete-confirm={action === "delete" ? "" : undefined}
          data-space-moderation-confirm={["approve","hide","reject"].includes(action) ? action : undefined}
          disabled={busy || (action==="acquire" && (checking||!Number.isInteger(quantity)||quantity<1||quantity>(post.offer?.remaining||0)))} onClick={() => {
            if(action==="acquire")onAcquire(quantity);
            else if (action === "report") onReport(reason,evidence);
            else if (action === "delete") onDelete();
            else onModerate(action);
          }}>
          {busy && <Loader2 size={15} className="ig-space-spinner" aria-hidden="true"/>}
          {action === "report" ? t("Отправить жалобу", "Send report") : t("Подтвердить", "Confirm")}
        </button>
      </div>
    </div>}
  </div>;
}

export function SpaceView(props: SpaceViewProps) {
  // Recreate private views on account switches rather than showing stale drafts,
  // own-post images or a moderator queue for even one paint.
  return <SpaceAccountView key={props.isGuest ? "guest" : "account:" + (props.accountId ?? "verified")} {...props}/>;
}

function SpaceAccountView({getToken, isGuest, accountId, draft:sourceDraft, onClearDraft:clearSourceDraft, onRequestAuth,onImportChat, lang = "ru"}: SpaceViewProps) {
  const [resale,setResale]=useState<SpacePublicationDraft|null>(null),[openCopy,setOpenCopy]=useState<string|null>(null);
  const [acquisitionMatches,setAcquisitionMatches]=useState<{id:string;matches:MarketSimilarity[]}|null>(null);
  const draft=sourceDraft||resale;
  const onClearDraft=()=>{setResale(null);clearSourceDraft()};
  const acquisition=useRef(new Map<string,string>());
  const ru = lang.toLowerCase().startsWith("ru");
  const t: Translate = (r, e) => ru ? r : e;
  const [filter, setFilter] = useState<Filter>("all");
  const [scope, setScope] = useState<Scope>("feed");
  const [items, setItems] = useState<SpaceSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [canModerate, setCanModerate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [post, setPost] = useState<SpacePost | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const tokenRef = useRef(getToken); tokenRef.current = getToken;
  const guestRef = useRef(isGuest); guestRef.current = isGuest;
  const accountRef = useRef(accountId); accountRef.current = accountId;
  const listGeneration = useRef(0);
  const moreController = useRef<AbortController | null>(null);
  const writeInFlight = useRef(false);
  const mounted = useRef(true);
  const getReadToken = useCallback(async () => {
    if (guestRef.current) return null;
    try { return await tokenRef.current(); } catch { return null; }
  }, []);
  const getWriteToken = async () => {
    if (guestRef.current) throw new SpaceRequestError(401);
    const token = await tokenRef.current().catch(() => null);
    if (!token) throw new SpaceRequestError(401);
    return token;
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; moreController.current?.abort(); }; }, []);
  useEffect(() => {
    setCanModerate(false); setScope("feed"); setSelectedId(null); setNotice(null); setDraftError(null);
  }, [isGuest, accountId]);
  useEffect(() => { setDraftError(null); }, [draft]);
  useEffect(() => {
    const generation = ++listGeneration.current;
    const controller = new AbortController();
    moreController.current?.abort(); moreController.current = null;
    setLoading(true); setLoadingMore(false); setItems([]); setCursor(null); setListError(null); setPageError(null);
    if(scope==="library"){setLoading(false);return ()=>controller.abort();}
    const run = async () => {
      try {
        const token = await getReadToken();
        const result = await listSpace(token, {kind: filter === "all" ? undefined : filter, mine: scope === "mine", review: scope === "review", signal: controller.signal});
        if (controller.signal.aborted || generation !== listGeneration.current) return;
        setItems(result.items); setCursor(result.nextCursor); setCanModerate(result.canModerate);
      } catch (error) {
        if (!controller.signal.aborted && generation === listGeneration.current) setListError(errorMessage(error, t));
      } finally {
        if (!controller.signal.aborted && generation === listGeneration.current) setLoading(false);
      }
    };
    void run();
    return () => { controller.abort(); moreController.current?.abort(); };
  // getReadToken is stable; account and locale invalidate any private presentation.
  }, [filter, scope, refresh, accountId, isGuest, ru, getReadToken]);
  useEffect(() => {
    if (!selectedId) { setPost(null); setDetailError(null); return; }
    const controller = new AbortController();
    setPost(null); setDetailError(null); setWriteError(null);
    void getReadToken().then(token => getSpacePost(selectedId, token, controller.signal)).then(value => {
      if (!controller.signal.aborted) setPost(value);
    }).catch(error => {
      if (!controller.signal.aborted) setDetailError(errorMessage(error, t));
    });
    return () => controller.abort();
  }, [selectedId, detailRefresh, accountId, isGuest, ru, getReadToken]);

  async function loadMore() {
    if (loading || !cursor || moreController.current) return;
    const controller = new AbortController(); moreController.current = controller;
    const generation = listGeneration.current;
    setLoadingMore(true); setPageError(null);
    try {
      const token = await getReadToken();
      const result = await listSpace(token, {kind: filter === "all" ? undefined : filter, mine: scope === "mine", review: scope === "review", cursor, signal: controller.signal});
      if (controller.signal.aborted || generation !== listGeneration.current) return;
      setItems(previous => { const seen = new Set(previous.map(item => item.id)); return [...previous, ...result.items.filter(item => !seen.has(item.id))]; });
      setCursor(result.nextCursor === cursor ? null : result.nextCursor);
      setCanModerate(result.canModerate);
    } catch (error) {
      if (!controller.signal.aborted && generation === listGeneration.current) setPageError(errorMessage(error, t));
    } finally {
      if (moreController.current === controller) {moreController.current = null; setLoadingMore(false);}
    }
  }

  async function runWrite(action: (token: string) => Promise<void>, setError: (message: string | null) => void) {
    if (writeInFlight.current) return;
    writeInFlight.current = true; setBusy(true); setError(null);
    try {
      const token = await getWriteToken();
      if (!mounted.current || guestRef.current) return;
      await action(token);
    }
    catch (error) { if (mounted.current) setError(errorMessage(error, t, true)); }
    finally { writeInFlight.current = false; if (mounted.current) setBusy(false); }
  }
  function publish(value: SpacePublicationDraft) {
    const startedAccount = accountRef.current;
    void runWrite(async token => {
      const result = await publishSpace(value, token);
      if (!mounted.current || startedAccount !== accountRef.current || guestRef.current) return;
      setNotice(result.status === "public" ? t("Публикация появилась в Space.", "Your publication is now in Space.") : t("Снимок отправлен на проверку. Он ещё не виден в публичной ленте.", "Your snapshot was submitted for review. It is not public yet."));
      setFilter("all"); setScope("mine"); setRefresh(previous => previous + 1);
      onClearDraft(); setSelectedId(result.id); setDetailRefresh(previous => previous + 1);
    }, setDraftError);
  }
  function remove() {
    if (!post?.mine) return;
    const id = post.id; const startedAccount = accountRef.current;
    void runWrite(async token => {
      await deleteSpacePost(id, token);
      if (!mounted.current || startedAccount !== accountRef.current) return;
      setSelectedId(null); setRefresh(previous => previous + 1);
      setNotice(t("Публикация удалена.", "Publication removed."));
    }, setWriteError);
  }
  function acquire(quantity:number){
    if(!post?.offer||post.offer.priceMinor!==0||post.offer.soldOut)return;
    const id=post.id,key=id+":"+quantity;let rid=acquisition.current.get(key);if(!rid){rid=crypto.randomUUID();acquisition.current.set(key,rid)}
    const startedAccount=accountRef.current;
    void runWrite(async token=>{const copy=await acquireSpace(id,quantity,rid!,token);if(!mounted.current || startedAccount!==accountRef.current)return;acquisition.current.delete(key);setSelectedId(null);setScope("library");setOpenCopy(copy.id);setAcquisitionMatches({id:copy.id,matches:copy.similarities||[]});setRefresh(r=>r+1);setNotice(t("Копия получена. Она независима от оригинала.","Copy acquired. It is independent of the original."))},setWriteError)
  }
  function report(reason: SpaceReportReason,evidence?:string) {
    if (!post || (!post.mine && post.status !== "public")) return;
    const id = post.id; const startedAccount = accountRef.current;
    void runWrite(async token => {
      await reportSpacePost(id, reason, token,evidence);
      if (!mounted.current || startedAccount !== accountRef.current) return;
      setSelectedId(null); setRefresh(previous => previous + 1);
      setNotice(t("Жалоба принята. Спасибо!", "Report received. Thank you!"));
    }, setWriteError);
  }
  function moderate(decision: "approve" | "hide" | "reject") {
    if (!post || !canModerate) return;
    const id = post.id; const startedAccount = accountRef.current;
    void runWrite(async token => {
      await moderateSpacePost(id, decision, token);
      if (!mounted.current || startedAccount !== accountRef.current) return;
      setSelectedId(null); setRefresh(previous => previous + 1);
      setNotice(t("Решение сохранено.", "Decision saved."));
    }, setWriteError);
  }

  return <section className="ig-space" data-space-view aria-label={t("Публичное пространство Space", "Public Space")}>
    <header className="ig-space-header">
      <div className="ig-space-header-heading"><span className="ig-space-header-symbol"><Globe2 size={24} aria-hidden="true"/></span><div><h1>Space</h1><p>{t("Работы сообщества IGseek", "Creations from the IGseek community")}</p></div></div>
      <button type="button" className="ig-space-button ig-space-button--primary" data-space-help aria-expanded={help} onClick={() => setHelp(previous => !previous)}><Plus size={18} aria-hidden="true"/>{t("Поделиться", "Share")}</button>
    </header>
    <PublicOriginProfile refresh={refresh}/>
    <PublicCreatorProfile refresh={refresh}/>
    {help && <aside className="ig-space-help">
      <strong>{t("Поделитесь тем, что создали", "Share something you've created")}</strong>
      <p>{t("Откройте нужный чат, приложение в Engine или полученное изображение и выберите «В Space». Вы увидите точный снимок перед отправкой. Ничего из личных диалогов не публикуется автоматически.", "Open a chat, an app in Engine or a generated image and choose “To Space.” Review the exact snapshot before submitting. Private conversations are never shared automatically.")}</p>
      {isGuest && onRequestAuth && <button type="button" className="ig-space-button" onClick={onRequestAuth}>{t("Войти для публикации", "Sign in to publish")}</button>}
    </aside>}
    <div className="ig-space-scope-row">
      <div className="ig-space-scopes" role="group" aria-label={t("Раздел ленты", "Feed section")}>
        <button type="button" data-space-scope="feed" aria-pressed={scope === "feed"} onClick={() => setScope("feed")}>{t("Лента", "Feed")}</button>
        {!isGuest && <button type="button" data-space-scope="mine" aria-pressed={scope === "mine"} onClick={() => setScope("mine")}>{t("Мои публикации", "My posts")}</button>}
        {!isGuest&&<button type="button" data-space-scope="library" aria-pressed={scope==="library"} onClick={()=>setScope("library")}>{t("Мои копии","My copies")}</button>}
        {!isGuest && canModerate && <button type="button" data-space-scope="review" aria-pressed={scope === "review"} onClick={() => setScope("review")}><ShieldCheck size={15} aria-hidden="true"/>{t("Проверка", "Review")}</button>}
      </div>
      <button type="button" className="ig-space-icon-button" aria-label={t("Обновить ленту", "Refresh feed")} disabled={loading} onClick={() => setRefresh(previous => previous + 1)}><RefreshCw size={17} aria-hidden="true"/></button>
    </div>
    <div className="ig-space-filters" role="group" aria-label={t("Тип публикаций", "Publication type")}>
      {FILTERS.map(kind => <button key={kind} type="button" data-space-filter={kind} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>{kindLabel(kind, t)}</button>)}
    </div>
    {notice && <p className="ig-space-notice" role="status"><Check size={15} aria-hidden="true"/>{notice}<button type="button" className="ig-space-icon-button" aria-label={t("Закрыть уведомление", "Dismiss notice")} onClick={() => setNotice(null)}><X size={15} aria-hidden="true"/></button></p>}
    {scope==="library"&&!isGuest?<SpaceLibrary token={getReadToken} t={t} openCopy={openCopy} similarities={acquisitionMatches?.id===openCopy?acquisitionMatches?.matches:undefined} onOpen={setOpenCopy} onRepublish={setResale} onImportChat={onImportChat} kind={filter} refresh={refresh}/>:loading ? <State kind="loading" title={t("Загружаем Space…", "Loading Space…")}/> : listError ? <State kind="error" title={listError} actionLabel={t("Повторить", "Try again")} action={() => setRefresh(previous => previous + 1)}/> :
      items.length === 0 ? <State kind="empty" title={scope === "mine" ? t("У вас пока нет публикаций.", "You haven't posted anything yet.") : scope === "review" ? t("Нет снимков для проверки.", "No snapshots to review.") : t("Здесь пока нет публикаций. Первая может быть вашей!", "It's quiet here. Yours could be the first post!")}/> :
      <div className="ig-space-grid" data-space-feed>
        {items.map(item => <SpaceCard key={item.id} post={item} t={t} ru={ru} onOpen={() => setSelectedId(item.id)} getReadToken={getReadToken}/>)}
      </div>}
    {pageError && <p className="ig-space-error" role="alert">{pageError}</p>}
    {!loading && cursor && <button type="button" className="ig-space-button ig-space-more" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore && <Loader2 size={16} className="ig-space-spinner" aria-hidden="true"/>}{t("Показать ещё", "Show more")}</button>}
    <Dialog open={Boolean(draft)} onOpenChange={open => {if (!open && !busy) onClearDraft();}}>
      {draft && <DialogContent data-space-draft-dialog className="ig-space-dialog">
        <DialogTitle>{t("Публикация в Space", "Share to Space")}</DialogTitle>
        <DialogDescription>{t("Проверьте снимок перед публикацией. Исходный материал останется личным.", "Review the snapshot before submitting. Your original material remains private.")}</DialogDescription>
        <PrivateDraft key={draft.title + draft.snapshot.kind} draft={draft} isGuest={isGuest} t={t} busy={busy} error={draftError} onRequestAuth={onRequestAuth} onCancel={onClearDraft} onSubmit={publish}/>
      </DialogContent>}
    </Dialog>
    <Dialog open={Boolean(selectedId) && !draft} onOpenChange={open => {if (!open && !busy) setSelectedId(null);}}>
      {selectedId && !draft && <DialogContent data-space-detail className="ig-space-dialog">
        <DialogTitle>{post?.title || t("Публикация Space", "Space publication")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Просмотр содержимого публикации", "Review publication content")}</DialogDescription>
        {post ? <PostDetails post={post} isGuest={isGuest} canModerate={canModerate} busy={busy} error={writeError} t={t} ru={ru}
          onRequestAuth={onRequestAuth} onDelete={remove} onReport={report} onModerate={moderate} onAcquire={acquire} inReview={scope==="review"} getReadToken={getReadToken}/>
          : detailError ? <State kind="error" title={detailError} actionLabel={t("Повторить", "Try again")} action={() => setDetailRefresh(previous => previous + 1)}/>
          : <State kind="loading" title={t("Загружаем публикацию…", "Loading publication…")}/>}
        <DialogClose asChild><button type="button" className="ig-space-button ig-space-detail-close" disabled={busy}>{t("Закрыть", "Close")}</button></DialogClose>
      </DialogContent>}
    </Dialog>
  </section>;
}
