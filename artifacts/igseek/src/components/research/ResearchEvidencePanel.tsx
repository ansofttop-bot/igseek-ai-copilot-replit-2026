import { useId, useState } from "react";

export type ResearchEvidencePhase = "plan" | "search" | "report" | "done" | "error" | "cancelled";
export interface ResearchEvidenceRound {
  query: string;
  status: "pending" | "searching" | "found" | "empty" | "failed";
  sourceIds?: readonly string[];
  discardedCount?: number;
}
export interface ResearchEvidenceSource { id: string; url: string; title: string; snippet?: string }
interface Props {
  isRu: boolean; phase: ResearchEvidencePhase; topic?: string;
  rounds: readonly ResearchEvidenceRound[]; sources: readonly ResearchEvidenceSource[];
}

const words = {
  en: {
    notes: "Research notebook", queries: "Search plan", sources: "Sources", source: "Source", status: "Status",
    pending: "Waiting", searching: "Searching", found: "Results found", empty: "No results", failed: "Search failed",
    plan: "Preparing search queries", search: "Collecting search results", report: "Writing the report",
    done: "Report finished", error: "Research interrupted", cancelled: "Research cancelled",
    noneYet: "Sources will appear here if a search returns results.", none: "No source links were collected.",
    partial: "Some searches did not return sources.", incomplete: "These are the results collected before the research stopped.",
    snippets: "Links and excerpts come from search results. They are not independent fact checks.",
    excerpt: "Search excerpt", query: "Query", export: "Download notes (.md)", exportFail: "Could not download the notes.",
    newTab: "opens in a new tab", untitled: "Untitled source", noQueries: "No search plan was recorded.",
    subtitle: "Search plan and sources, not the final report.",
    discarded: "Search results filtered out", totalDiscarded: "Filtered out across searches", retained: "Selected sources", relevance: "Results are selected by topic relevance, not by whether their claims are true.",
    noRelevant: "No sufficiently relevant sources were found. Try a more specific subject or name a source.",
    limitedEvidence: "Some queries have insufficient evidence. The report may not cover those questions.",
    excludedRound: "Excluded as insufficiently relevant",
  },
  ru: {
    notes: "Материалы исследования", queries: "План поиска", sources: "Источники", source: "Источник", status: "Статус",
    pending: "В очереди", searching: "Идёт поиск", found: "Найдены результаты", empty: "Нет результатов", failed: "Ошибка поиска",
    plan: "Составляем поисковые запросы", search: "Собираем результаты поиска", report: "Готовим отчёт",
    done: "Отчёт завершён", error: "Исследование прервано", cancelled: "Исследование отменено",
    noneYet: "Ссылки появятся здесь, если поиск вернёт результаты.", none: "Поиск не вернул ссылок на источники.",
    partial: "По части запросов источники не получены.", incomplete: "Показаны результаты, полученные до остановки исследования.",
    snippets: "Ссылки и выдержки получены из поисковой выдачи. Это не независимая проверка фактов.",
    excerpt: "Выдержка из поиска", query: "Запрос", export: "Скачать материалы (.md)", exportFail: "Не удалось скачать материалы.",
    newTab: "откроется в новой вкладке", untitled: "Источник без названия", noQueries: "План поиска не записан.",
    subtitle: "План поиска и источники, без текста итогового отчёта.",
    discarded: "Отсеяно результатов", totalDiscarded: "Отсеяно в поиске", retained: "Отобрано источников", relevance: "Результаты отобраны по соответствию теме, а не по достоверности утверждений.",
    noRelevant: "Подходящих по теме источников не найдено. Попробуйте уточнить тему или назвать источник.",
    limitedEvidence: "Для части запросов недостаточно материалов. Отчёт может не охватывать эти вопросы.",
    excludedRound: "Недостаточно релевантных результатов",
  },
} as const;

function clean(value: string | undefined, limit: number) {
  return (value || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}
function publicLink(value: string) {
  try {
    if (!value || value.length > 4096 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
    const u = new URL(value);
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    return u;
  } catch { return null; }
}
// External titles, queries and snippets are always plain text; protect Markdown markup on export too.
function md(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\`*_\[\]{}()#+.!|~\-]/g, "\\$&");
}

const css = `
.ig-evidence{min-width:0;font-size:.81rem;line-height:1.45;color:var(--foreground,inherit);overflow-wrap:anywhere}
.ig-evidence p,.ig-evidence ol,.ig-evidence h3{margin:0}.ig-evidence .ie-kicker{font-weight:650;font-size:.85rem}
.ig-evidence .ie-summary{display:flex;align-items:center;justify-content:space-between;gap:.45rem;color:var(--muted-foreground,inherit);margin:.4rem 0}
.ig-evidence details{border-top:1px solid var(--border,#8886)}
.ig-evidence summary{cursor:pointer;min-height:44px;display:list-item;align-content:center;font-weight:600;list-style-position:inside}
.ig-evidence :is(summary,button,a):focus-visible{outline:2px solid var(--primary,currentColor);outline-offset:-2px;border-radius:.35rem}
.ig-evidence .ie-scroll{max-height:min(37vh,21rem);max-height:min(37dvh,21rem);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:0 .2rem .25rem}
.ig-evidence .ie-list{list-style:none;padding:0}.ig-evidence .ie-list>li{padding:.45rem 0}.ig-evidence .ie-list>li+li{border-top:1px solid var(--border,#8886)}
.ig-evidence .ie-index,.ig-evidence .ie-meta{color:var(--muted-foreground,inherit);font-size:.75rem}.ig-evidence .ie-index{font-variant-numeric:tabular-nums;font-weight:600}
.ig-evidence .ie-link{color:var(--foreground,inherit);display:flex;flex-direction:column;justify-content:center;min-height:44px;text-decoration:none}
.ig-evidence .ie-link strong{font-weight:600}.ig-evidence .ie-link:hover strong,.ig-evidence .ie-link:focus-visible strong{text-decoration:underline}
.ig-evidence .ie-filter{font-size:.77rem;line-height:1.45;color:var(--muted-foreground,inherit);padding:.25rem 0}.ig-evidence .ie-filter strong{font-weight:600;color:var(--foreground,inherit)}
.ig-evidence .ie-note{color:var(--muted-foreground,inherit);margin:.3rem 0 .45rem}.ig-evidence .ie-export{min-height:44px;border:1px solid var(--border,#8886);border-radius:.7rem;padding:0 .75rem;margin:.5rem 0 .2rem;background:var(--muted,transparent);color:var(--foreground,inherit);font:inherit;cursor:pointer}
.ig-evidence .ie-clip{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
`;

/** A bounded, read-only view of the current run's search receipts. No requests or persistence. */
export function ResearchEvidencePanel({ isRu, phase, topic, rounds, sources }: Props) {
  const t = isRu ? words.ru : words.en;
  const id = useId();
  const [exportError, setExportError] = useState(false);
  const byHref = new Map<string, { href: string; host: string; title: string; snippet: string; ids: Set<string> }>();
  for (const receipt of sources) {
    const url = publicLink(receipt.url);
    if (!url) continue;
    const item = byHref.get(url.href);
    if (item) { item.ids.add(receipt.id); continue; }
    byHref.set(url.href, { href: url.href, host: url.host, title: clean(receipt.title, 400) || t.untitled,
      snippet: clean(receipt.snippet, 1400), ids: new Set([receipt.id]) });
  }
  const items = [...byHref.values()];
  const end = phase === "done" || phase === "error" || phase === "cancelled";
  const interrupted = phase === "error" || phase === "cancelled";
  const misses = rounds.some(q => q.status === "failed" || q.status === "empty");
  const discardedFor = (q: ResearchEvidenceRound) =>
    Number.isSafeInteger(q.discardedCount) && q.discardedCount! >= 0 ? q.discardedCount! : undefined;
  const hasSelection = rounds.some(q => discardedFor(q) !== undefined);
  const discardedTotal = rounds.reduce((sum, q) => sum + (discardedFor(q) ?? 0), 0);
  const insufficient = rounds.some(q => q.status === "empty" && discardedFor(q) !== undefined);
  const relevanceNote = insufficient
    ? !items.length && end ? t.noRelevant : items.length ? t.limitedEvidence : ""
    : "";
  const discardSummary = (n: number) => `${t.discarded}: ${n}`;
  const overallDiscardSummary = `${t.totalDiscarded}: ${discardedTotal}`;
  const references = (round: ResearchEvidenceRound) => items.flatMap((src, i) =>
    round.sourceIds?.some(k => src.ids.has(k)) ? [i + 1] : []);
  const queriesFor = (index: number) => rounds.flatMap((q, i) => references(q).includes(index) ? [i + 1] : []);
  const emptyText = end || phase === "report" ? t.none : t.noneYet;
  function download() {
    if (!items.length) return;
    let url = "";
    try {
      const parts = [`# ${t.notes}`, t.subtitle, ...(topic ? [md(clean(topic, 600))] : []), `${t.status}: ${t[phase]}`,
        ...(hasSelection ? [overallDiscardSummary, t.relevance] : []), ...(relevanceNote ? [relevanceNote] : []),
        `## ${t.queries}`, ...rounds.map((q, i) => {
          const refs = references(q);
          const excluded = discardedFor(q);
          return `${i+1}. ${md(clean(q.query, 600))} (${t[q.status]}${refs.length ? `; ${t.sources}: ${refs.join(", ")}` : ""}${excluded !== undefined ? `; ${discardSummary(excluded)}` : ""})`;
        }), ...(!rounds.length ? [t.noQueries] : []), `## ${t.sources}`, t.snippets,
        ...items.flatMap((s, i) => [`### ${i+1}. ${md(s.title)}`, `<${s.href}>`, ...(s.snippet ? [`${t.excerpt}: ${md(s.snippet)}`] : [])])];
      url = URL.createObjectURL(new Blob([parts.join("\n\n")+"\n"], {type:"text/markdown;charset=utf-8"}));
      const a = document.createElement("a"); a.href=url; a.download="IGseek-research-notes.md"; document.body.append(a);
      try { a.click(); } finally { a.remove(); }
      setExportError(false);
    } catch { setExportError(true); }
    finally { if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1200); }
  }
  return <section className="ig-evidence" aria-labelledby={id}>
    <style>{css}</style>
    <div className="ie-summary"><h3 id={id} className="ie-kicker">{t.notes}</h3><span>{hasSelection ? t.retained : t.sources}: {items.length}</span></div>
    <p role="status" aria-atomic="true" className="ie-clip">{t[phase]}. {hasSelection ? t.retained : t.sources}: {items.length}.{hasSelection && ` ${overallDiscardSummary}.`}</p>
    {interrupted && <p className="ie-note">{t[phase]}. {items.length > 0 && t.incomplete}</p>}
    {hasSelection && <p className="ie-filter"><strong>{overallDiscardSummary}.</strong> {t.relevance}</p>}
    {relevanceNote && <p className="ie-note">{relevanceNote}</p>}
    {misses && !interrupted && !relevanceNote && <p className="ie-note">{t.partial}</p>}
    <div className="ie-scroll">
      <details><summary>{t.queries} ({rounds.length})</summary>
        {rounds.length ? <ol className="ie-list">{rounds.map((q, i) => {
          const refs = references(q);
          return <li key={i}><span className="ie-index">{t.query} {i+1}</span><p>{clean(q.query, 600)}</p>
            <p className="ie-meta">{q.status === "empty" && (discardedFor(q) ?? 0) > 0 ? t.excludedRound : t[q.status]}{refs.length ? ` · ${t.sources}: ${refs.join(", ")}` : ""}{discardedFor(q) !== undefined ? ` · ${discardSummary(discardedFor(q)!)}` : ""}</p></li>;
        })}</ol> : <p className="ie-note">{phase === "plan" ? t.plan : t.noQueries}</p>}
      </details>
      {items.length ? <details><summary>{t.sources} ({items.length})</summary>
        <p className="ie-note">{t.snippets}</p>
        <ol className="ie-list">{items.map((s, i) => {
          const qs = queriesFor(i+1);
          return <li key={s.href}><a className="ie-link" href={s.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
            <span className="ie-index">{t.source} {i+1} · {s.host}</span><strong>{s.title} ↗</strong><span className="ie-clip"> ({t.newTab})</span></a>
            {s.snippet && <p><span className="ie-meta">{t.excerpt}: </span>{s.snippet}</p>}
            {qs.length > 0 && <p className="ie-meta">{t.query}: {qs.join(", ")}</p>}</li>;
        })}</ol><button className="ie-export" type="button" onClick={download}>{t.export}</button>
        {exportError && <p role="alert">{t.exportFail}</p>}
      </details> : <p className="ie-note">{emptyText}</p>}
    </div>
  </section>;
}
