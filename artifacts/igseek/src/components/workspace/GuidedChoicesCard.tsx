import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Copy, GitFork } from "lucide-react";
import type { CastCardContext } from "@/lib/cast-client";
import { GUIDED_LIMITS, parseGuidedStep } from "@/lib/guided-choices";
import { requestGuidedStep } from "@/lib/guided-client";
import { buildGuidedTurn } from "@/lib/guided-draft";
import {
  attachGuidedChild,
  guidedChild,
  guidedTreeIsDurable,
  mergeGuidedPaths,
  watchGuidedDeletion,
  guidedSlot,
  loadGuidedTree,
  MAX_GUIDED_NODES,
  saveGuidedTree,
  type GuidedSlot,
  type GuidedTree,
} from "@/lib/guided-tree";
import "./guided-choices.css";

/** Reveal one explicit choice in the Assistant's own pane. Native focus/scroll
 * does not account for the floating fox; never move the outer page or composer. */
export function revealAssistantChoice(anchor: HTMLElement) {
  const feed = anchor.closest<HTMLElement>("[data-fox-float-feed]");
  const header = feed?.closest('.seek-shell')?.querySelector(':scope > .seek-head');
  if (!feed || !header) return;
  const pane = feed.getBoundingClientRect();
  // The scrim has a painted tail below the header that changes with the IME.
  const tail = Math.max(0, -(parseFloat(getComputedStyle(header, "::before").bottom) || 0));
  const top = Math.max(pane.top, header.getBoundingClientRect().bottom + tail) + 8;
  const bottom = pane.bottom - 12;
  if (bottom <= top) return;
  const question = anchor.getBoundingClientRect();
  const first = anchor.closest("[data-guided-card]")?.querySelector("[data-guided-choice]");
  const end = first?.getBoundingClientRect().bottom ?? question.bottom;
  // Prioritize the question when a very long option can't fit at once.
  const delta = question.top < top ? question.top - top
    : Math.min(question.top - top, Math.max(0, end - bottom));
  if (Math.abs(delta) > 1) feed.scrollTop += delta;
}

export function GuidedChoicesCard({
  artifactId,
  messageId,
  content,
  ru,
  context,
}: {
  artifactId: string;
  messageId?: string;
  content: string;
  ru: boolean;
  context?: CastCardContext;
}) {
  const root = useMemo(() => parseGuidedStep(content), [content]);
  const slot = guidedSlot(context, messageId, artifactId);
  const initial = useMemo(
    () =>
      root && slot && !root.final && !root.decisions.length
        ? loadGuidedTree(slot, root)
        : null,
    [root, slot?.key],
  );
  // Never authorize an action solely from generic model output, a foreign
  // history/import, or a marker string. On other devices the text stays readable.
  if (!root || !context || !slot || !initial) return null;
  return (
    <GuidedRun
      key={JSON.stringify([slot.key, content])}
      {...{ slot, initial, ru, context }}
    />
  );
}

function GuidedRun({
  slot,
  initial,
  ru,
  context,
}: {
  slot: GuidedSlot;
  initial: GuidedTree;
  ru: boolean;
  context: CastCardContext;
}) {
  const l = (a: string, b: string) => (ru ? a : b);
  const [tree, setTree] = useState(initial),
    treeRef = useRef(tree),
    seq = useRef(0);
  const [versions, setVersions] = useState(false),
    [compare, setCompare] = useState(false);
  const [pair, setPair] = useState<[string, string]>(["", ""]);
  const [details, setDetails] = useState(false),
    [inputs, setInputs] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState(""),
    [saveFailed, setSaveFailed] = useState(() => !guidedTreeIsDurable(slot));
  const [gone, setGone] = useState(false),
    revision = useRef(0);
  const focusHeading = useRef<HTMLHeadingElement>(null),
    focusQuestion = useRef<HTMLParagraphElement>(null),
    [focusEpoch, setFocusEpoch] = useState(0);
  useLayoutEffect(() => {
    if (!focusEpoch) return;
    const target = focusQuestion.current ?? focusHeading.current;
    target?.focus({ preventScroll: true });
    if (target && context.workspace === "assistant") revealAssistantChoice(target);
  }, [focusEpoch, context.workspace]);
  const [pending, setPending] = useState<{
    parentId: string;
    input: string;
  } | null>(null);
  const [retry, setRetry] = useState<{
    parentId: string;
    input: string;
  } | null>(null);
  const flight = useRef<AbortController | null>(null),
    mounted = useRef(false);
  const statusId = useId(),
    versionsId = useId(),
    compareId = useId(),
    inputId = useId();
  useLayoutEffect(() => {
    mounted.current = true;
    const onDelete = () => {
      mounted.current = false;
      flight.current?.abort();
      setGone(true);
    };
    const stop = watchGuidedDeletion(slot, onDelete);
    if (!loadGuidedTree(slot, initial.nodes[0].step)) onDelete();
    return () => {
      stop();
      mounted.current = false;
      flight.current?.abort();
    };
  }, [slot.key]);
  const node = tree.nodes.find((n) => n.id === tree.activeId)!;
  const currentInput = inputs[node.id] ?? "",
    paths = tree.nodes.slice(1);
  function commit(next: GuidedTree, selectResult = false) {
    if (!mounted.current) return;
    if (!loadGuidedTree(slot, next.nodes[0].step)) {
      mounted.current = false;
      flight.current?.abort();
      setGone(true);
      return;
    }
    const rev = ++revision.current;
    treeRef.current = next;
    setTree(next);
    void saveGuidedTree(slot, next, selectResult).then((saved) => {
      if (!mounted.current || rev !== revision.current) return;
      const latest = loadGuidedTree(slot, next.nodes[0].step);
      if (!latest) {
        mounted.current = false;
        flight.current?.abort();
        setGone(true);
        return;
      }
      // Merge into local ids so typed drafts, pending requests and focus stay on
      // the same path even when another tab allocated different numeric ids.
      const merged = mergeGuidedPaths(treeRef.current, latest);
      if (merged) {
        const selected = latest.nodes.find((n) => n.id === latest.chosenId);
        const chosen = selected
          ? (merged.nodes.find(
              (n) =>
                JSON.stringify(n.step.decisions) ===
                JSON.stringify(selected.step.decisions),
            )?.id ?? null)
          : null;
        const state = { ...merged, chosenId: chosen };
        treeRef.current = state;
        setTree(state);
      }
      setSaveFailed(!saved);
    });
  }
  function navigate(id: string) {
    const t = treeRef.current;
    if (!t.nodes.some((n) => n.id === id)) return;
    seq.current++;
    commit({ ...t, activeId: id });
    setVersions(false);
    setCompare(false);
    setDetails(false);
    setNotice("");
    setFocusEpoch((x) => x + 1);
  }
  async function submit(raw: string) {
    if (!mounted.current) return;
    // Reread immediately before calling a model: completed paths from a
    // different tab are local replays, not separate chargeable requests.
    const latest = loadGuidedTree(slot, initial.nodes[0].step);
    if (!latest) {
      mounted.current = false;
      flight.current?.abort();
      setGone(true);
      return;
    }
    const merged = mergeGuidedPaths(treeRef.current, latest);
    if (merged) {
      treeRef.current = merged;
      setTree(merged);
    }
    const parent = treeRef.current.nodes.find(
      (n) => n.id === treeRef.current.activeId,
    )!;
    const input = raw.trim(),
      existing = guidedChild(treeRef.current, parent.id, input);
    if (existing) {
      navigate(existing.id);
      return;
    }
    if (flight.current || treeRef.current.nodes.length >= MAX_GUIDED_NODES)
      return;
    const turn = buildGuidedTurn(parent.step, input, false, null);
    if (!turn) {
      setNotice(
        l(
          "Не удалось принять ответ. Проверьте текст.",
          "Check your answer and try again.",
        ),
      );
      return;
    }
    // A reply may finish after the reader has scrolled up or started typing a
    // different draft. Preserve their position/focus rather than pulling them back.
    const feed = context.workspace === "assistant" ? focusHeading.current?.closest<HTMLElement>("[data-fox-float-feed]") : null;
    const startScroll = feed?.scrollTop ?? 0;
    const startFocus = document.activeElement;
    const ctl = new AbortController(),
      startSeq = seq.current;
    flight.current = ctl;
    setPending({ parentId: parent.id, input });
    setRetry(null);
    setNotice("");
    try {
      const step = await requestGuidedStep(context, turn, ctl.signal);
      if (!mounted.current || ctl.signal.aborted || flight.current !== ctl)
        return;
      const t = treeRef.current,
        follow = seq.current === startSeq && t.activeId === parent.id;
      const next = attachGuidedChild(t, parent.id, input, step, follow);
      if (!next) throw Error("invalid");
      commit(next);
      setInputs((prev) =>
        prev[parent.id]?.trim() === input ? { ...prev, [parent.id]: "" } : prev,
      );
      if (follow) {
        if (!feed || (Math.abs(feed.scrollTop - startScroll) < 3 &&
            (document.activeElement === startFocus || document.activeElement === document.body))) {
          setFocusEpoch((x) => x + 1);
        }
        setDetails(false);
        setCompare(false);
        setVersions(false);
      } else
        setNotice(
          l(
            "Другой вариант готов в списке версий.",
            "The other path is ready in Versions.",
          ),
        );
    } catch (err) {
      if (!mounted.current || ctl.signal.aborted || flight.current !== ctl)
        return;
      setRetry({ parentId: parent.id, input });
      const code = err instanceof Error ? err.message : "";
      setNotice(
        code === "auth"
          ? l(
              "Войдите в тот же аккаунт, чтобы продолжить.",
              "Sign in to the same account to continue.",
            )
          : code === "limit"
            ? l(
                "Достигнут лимит запросов. Ваши варианты остались на месте.",
                "Request limit reached. Your paths are still here.",
              )
            : l(
                "Не удалось получить новый вариант. Предыдущие сохранены.",
                "Could not generate the new path. Your existing versions are unchanged.",
              ),
      );
    } finally {
      if (flight.current === ctl) {
        flight.current = null;
        if (mounted.current) setPending(null);
      }
    }
  }
  function startCompare() {
    if (compare) {
      setCompare(false);
      return;
    }
    const neighbors = paths.filter(
      (n) => n.parentId === (node.parentId ?? node.id),
    );
    const a = paths.find((n) => n.id === node.id) ?? neighbors[0] ?? paths[0];
    const b =
      neighbors.find((n) => n.id !== a?.id) ??
      paths.find((n) => n.id !== a?.id);
    if (!a || !b) return;
    setPair([a.id, b.id]);
    setCompare(true);
    setVersions(false);
  }
  const shortName = (id: string) => {
    const leaf = tree.nodes.find((n) => n.id === id);
    if (!leaf?.parentId) return l("Начало", "Start");
    if (paths.filter((n) => n.input === leaf.input).length === 1)
      return leaf.input;
    // The full path also distinguishes the same move on different parents.
    const labels = [leaf.input];
    let parent = tree.nodes.find((n) => n.id === leaf.parentId);
    while (parent?.parentId) {
      labels.unshift(parent.input);
      parent = tree.nodes.find((n) => n.id === parent!.parentId);
    }
    return labels.join(" › ");
  };
  const pathStatus = l("Открыт вариант: ", "Open path: ") + shortName(node.id);
  async function copyDraft() {
    const text = treeRef.current.nodes.find(
      (n) => n.id === treeRef.current.activeId,
    )!.step.draft;
    try {
      await navigator.clipboard.writeText(text);
      if (mounted.current) setNotice(l("Текст скопирован.", "Draft copied."));
    } catch {
      if (mounted.current)
        setNotice(
          l(
            "Выделите черновик и скопируйте вручную.",
            "Select the draft text and copy it manually.",
          ),
        );
    }
  }
  if (gone) return null;
  return (
    <section
      data-guided-card=""
      className="ig-rewind"
      aria-label={l("Перемотка решения", "Decision rewind")}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      <header>
        <GitFork size={16} aria-hidden="true" />
        <h3 ref={focusHeading} tabIndex={-1} data-guided-heading={context.workspace === "chat" || node.step.final ? "" : undefined}>
          {l("Перемотка решения", "Decision rewind")}
        </h3>
      </header>
      <p className="ig-rewind-hint">
        {l("Репетиция, не прогноз. Варианты доступны на этом устройстве.", "Simulation, not a prediction. Versions are available on this device.")}
      </p>
      <div className="ig-rewind-draft" data-guided-draft="">
        {node.step.draft}
      </div>
      {!node.step.final && (
        <div className="ig-rewind-options">
          <p ref={context.workspace === "assistant" ? focusQuestion : undefined}
            className={context.workspace === "assistant" ? "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-current focus-visible:outline-offset-2" : undefined}
            role={context.workspace === "assistant" ? "heading" : undefined}
            aria-level={context.workspace === "assistant" ? 4 : undefined}
            data-guided-heading={context.workspace === "assistant" ? "" : undefined}
            tabIndex={context.workspace === "assistant" ? -1 : undefined}>
            <strong>{node.step.question}</strong>
          </p>
          {node.step.options.map((o, i) => {
            const exists = guidedChild(tree, node.id, o.label);
            return (
              <button
                type="button"
                className="ig-rewind-option"
                key={o.label}
                data-guided-choice={i}
                disabled={
                  !exists &&
                  (!!pending || tree.nodes.length >= MAX_GUIDED_NODES)
                }
                onClick={() => void submit(o.label)}
              >
                <strong>{o.label}</strong>
                <span>{o.impact}</span>
                {exists && (
                  <small>{l("Открыть вариант", "Open saved path")}</small>
                )}
              </button>
            );
          })}
          <button
            className="ig-rewind-text"
            type="button"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            {l("Свой ход", "Write your own move")}
          </button>
          {details && (
            <div className="ig-rewind-input">
              <label htmlFor={inputId}>{l("Ваш вариант", "Your move")}</label>
              <textarea
                id={inputId}
                value={currentInput}
                maxLength={GUIDED_LIMITS.answer}
                rows={2}
                onChange={(e) =>
                  setInputs((prev) => ({ ...prev, [node.id]: e.target.value }))
                }
              />
              <button
                type="button"
                disabled={
                  !currentInput.trim() ||
                  !!pending ||
                  tree.nodes.length >= MAX_GUIDED_NODES
                }
                onClick={() => void submit(currentInput)}
              >
                {l("Попробовать", "Try this move")}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="ig-rewind-tools">
        {node.parentId && (
          <button
            type="button"
            data-guided-back=""
            onClick={() => navigate(node.parentId!)}
          >
            <ArrowLeft size={15} />
            {l("К развилке", "Back to fork")}
          </button>
        )}
        {paths.length > 0 && (
          <button
            type="button"
            data-guided-versions=""
            aria-expanded={versions}
            aria-controls={versionsId}
            onClick={() => {
              setVersions(!versions);
              setCompare(false);
            }}
          >
            {l("Версии", "Versions")} · {paths.length}
            <ChevronDown size={14} />
          </button>
        )}
        {paths.length >= 2 && (
          <button
            type="button"
            data-guided-compare=""
            aria-expanded={compare}
            aria-controls={compareId}
            onClick={startCompare}
          >
            {l("Сравнить", "Compare")}
          </button>
        )}
      </div>
      {versions && (
        <div id={versionsId} className="ig-rewind-versions">
          {tree.nodes.map((n) => (
            <button
              type="button"
              key={n.id}
              data-guided-open={n.id}
              aria-current={n.id === node.id ? "true" : undefined}
              onClick={() => navigate(n.id)}
            >
              <span>{shortName(n.id)}</span>
              {n.id === node.id && <small>{l("Открыт", "Open")}</small>}
              {tree.chosenId === n.id && (
                <Check size={14} aria-label={l("Выбран", "Selected")} />
              )}
            </button>
          ))}
        </div>
      )}
      {compare && (
        <div id={compareId} className="ig-rewind-compare">
          {pair.map((id, i) => (
            <div key={i}>
              <label>
                {l("Версия", "Version")} {i + 1}
                <select
                  title={shortName(id)}
                  aria-describedby={compareId + "-path-" + i}
                  value={id}
                  onChange={(e) => {
                    const next: [string, string] = [...pair];
                    next[i] = e.target.value;
                    setPair(next);
                  }}
                >
                  {paths
                    .filter((n) => n.id !== pair[1 - i])
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {shortName(n.id)}
                      </option>
                    ))}
                </select>
              </label>
              <small id={compareId + "-path-" + i}>{shortName(id)}</small>
              <p>{tree.nodes.find((n) => n.id === id)?.step.draft}</p>
              <button type="button" onClick={() => navigate(id)}>
                {l("Открыть вариант", "Open path")}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="ig-rewind-tools ig-rewind-result">
        <button
          type="button"
          data-guided-select=""
          aria-pressed={tree.chosenId === node.id}
          onClick={() => {
            seq.current++;
            commit({ ...treeRef.current, chosenId: node.id }, true);
            setNotice(
              l(
                "Результат выбран. Остальные версии сохранены.",
                "Result selected. Other paths are kept.",
              ),
            );
          }}
        >
          <Check size={15} />
          {tree.chosenId === node.id
            ? l("Результат выбран", "Result selected")
            : l("Выбрать этот результат", "Choose this result")}
        </button>
        {tree.chosenId === node.id && context.useGuidedDraft && (
          <button
            type="button"
            data-guided-use=""
            onClick={() => {
              const added = context.useGuidedDraft!(node.step.draft);
              setNotice(
                added
                  ? l(
                      "Добавлено в поле сообщения. Ничего не отправлено.",
                      "Added to the composer. Nothing was sent.",
                    )
                  : l(
                      "Поле сообщения занято. Можно скопировать вариант.",
                      "The composer is busy. You can still copy this version.",
                    ),
              );
            }}
          >
            {l("Взять в черновик", "Use as draft")}
          </button>
        )}
        <button
          type="button"
          data-guided-copy=""
          onClick={() => void copyDraft()}
        >
          <Copy size={15} />
          {l("Копировать", "Copy draft")}
        </button>
      </div>
      {tree.nodes.length >= MAX_GUIDED_NODES && (
        <small>
          {l(
            "Достигнут предел версий. Все прежние варианты доступны.",
            "Version limit reached. Your saved paths are still available.",
          )}
        </small>
      )}
      {(!slot.durable || saveFailed) && (
        <small>
          {l(
            "Версии доступны до перезагрузки страницы.",
            "Versions on this page reset when you reload.",
          )}
        </small>
      )}
      <p role="status" id={statusId} aria-live="polite">
        {pathStatus}
        {pending
          ? " · " + l("Готовлю вариант…", "Generating path…")
          : notice
            ? " · " + notice
            : ""}
      </p>
      {pending && (
        <button
          className="ig-rewind-text"
          type="button"
          onClick={() => {
            flight.current?.abort();
            setNotice(
              l(
                "Остановлено. Прежние версии сохранены.",
                "Stopped. Your previous versions are unchanged.",
              ),
            );
          }}
        >
          {l("Остановить", "Stop")}
        </button>
      )}
      {retry?.parentId === node.id && !pending && (
        <button
          type="button"
          data-guided-retry=""
          onClick={() => void submit(retry.input)}
        >
          {l("Повторить запрос", "Retry request")}
        </button>
      )}
    </section>
  );
}
