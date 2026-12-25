import { useEffect, useState } from "react";
import { readApiJson } from "@/lib/api-response";
import registry from "../../../skills/registry.json";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { skillRequestLine, requestedSkillId } from "@/lib/skill-request";
import {
  deleteCustomSkill,
  loadCustomSkills,
  slugifySkillId,
  toggleCustomSkillAlwaysOn,
  upsertCustomSkill,
  type CustomSkill,
} from "@/lib/custom-skills";
import { useLang } from "@/lib/i18n";
import { Layers, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react";

type Props = {
  open: boolean;
  onClose: () => void;
  draft: string;
  onChange: (draft: string) => void;
  t: (key: string) => string;
};

const SKILL_TEMPLATES = [
  {
    titleRu: "Код-ревьюер",
    titleEn: "Code Reviewer",
    category: "Engineering",
    descRu: "Находит баги, уязвимости и узкие места в коде",
    descEn: "Finds bugs, security issues, and bottlenecks",
    instructionsRu:
      "Анализируй присланный код строго как Senior-инженер: сначала выдели критические баги и уязвимости, затем проблемы производительности и читаемости, и сразу дай исправленный фрагмент кода.",
    instructionsEn:
      "Review submitted code as a Senior Engineer: list critical bugs and security issues first, then performance/readability notes, and provide a clean fixed snippet.",
  },
  {
    titleRu: "Редактор текстов",
    titleEn: "Sharp Editor",
    category: "Writing",
    descRu: "Убирает воду и делает текст живым и убедительным",
    descEn: "Removes fluff and sharpens clarity",
    instructionsRu:
      "Переписывай тексты в информационном стиле: без канцеляризмов и воды, короткие энергичные фразы, сохраняй смысл и авторский тон.",
    instructionsEn:
      "Rewrite text with crisp clarity: remove filler and jargon, use active voice, preserve meaning and tone.",
  },
  {
    titleRu: "Стратег-аналитик",
    titleEn: "Product Strategist",
    category: "Strategy",
    descRu: "Разбирает идеи на риски, метрики и план запуска",
    descEn: "Breaks ideas into risks, metrics, and launch plan",
    instructionsRu:
      "Любую идею оценивай структурно: 1) главная ценность, 2) 3 скрытых риска, 3) ключевые метрики, 4) пошаговый план на первую неделю.",
    instructionsEn:
      "Evaluate ideas structurally: 1) core value, 2) top 3 risks, 3) key metrics, 4) actionable week-1 launch plan.",
  },
];

export function SkillsCatalog({ open, onClose, draft, onChange, t }: Props) {
  const lang = useLang();
  const ru = lang === "ru";

  const [activeTab, setActiveTab] = useState<"custom" | "catalog">("custom");
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState(registry.skills);
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "live" | "offline">("loading");
  const [reload, setReload] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);

  // Custom skills state
  const [customSkills, setCustomSkills] = useState<CustomSkill[]>(() => loadCustomSkills());
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formCategory, setFormCategory] = useState("Custom");
  const [formDesc, setFormDesc] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formKeywords, setFormKeywords] = useState("");
  const [formAlwaysOn, setFormAlwaysOn] = useState(false);

  useEffect(() => {
    const sync = () => setCustomSkills(loadCustomSkills());
    window.addEventListener("igseek:custom-skills-changed", sync);
    if (open) sync();
    return () => window.removeEventListener("igseek:custom-skills-changed", sync);
  }, [open]);

  useEffect(() => {
    if (!open || !detailId) return;
    const controller = new AbortController();
    setDetail(null);
    setDetailFailed(false);
    fetch("/api/skills?id=" + encodeURIComponent(detailId), { signal: controller.signal })
      .then((r) => readApiJson<{ content: string }>(r))
      .then((data) => {
        if (!controller.signal.aborted) {
          if (typeof data.content !== "string") throw new Error("Invalid skill");
          setDetail(data.content);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetailFailed(true);
      });
    return () => controller.abort();
  }, [open, detailId, reload]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setCatalogStatus("loading");
    fetch("/api/skills", { signal: controller.signal })
      .then((response) => readApiJson<{ skills: typeof registry.skills }>(response))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data.skills)) throw new Error("Invalid skills catalog");
        setCatalog(
          data.skills.filter(
            (s) =>
              s &&
              s.id !== "project-map" &&
              typeof s.id === "string" &&
              /^[a-z0-9-]{1,64}$/.test(s.id) &&
              typeof s.title === "string" &&
              typeof s.source === "string" &&
              typeof s.license === "string" &&
              typeof s.category === "string" &&
              Array.isArray(s.keywords),
          ),
        );
        setCatalogStatus("live");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalog(registry.skills);
          setCatalogStatus("offline");
        }
      });
    return () => controller.abort();
  }, [open, reload]);

  const selected = requestedSkillId(draft);
  const q = query.trim().toLowerCase();
  const items = catalog.filter((skill) =>
    [skill.title, skill.id, skill.category, ...skill.keywords].join(" ").toLowerCase().includes(q),
  );
  const filteredCustom = customSkills.filter((skill) =>
    [skill.title, skill.id, skill.category, skill.description, ...skill.keywords]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );

  function choose(id: string) {
    const clean = draft.replace(/^\[IGseek skill: [a-z0-9-]{1,64}\][ \t\r]*\n?/gm, "").trimEnd();
    onChange(selected === id ? clean : [clean, skillRequestLine(id)].filter(Boolean).join("\n"));
    onClose();
  }

  function startNewSkill() {
    setEditingId(null);
    setFormTitle("");
    setFormCategory("Custom");
    setFormDesc("");
    setFormInstructions("");
    setFormKeywords("");
    setFormAlwaysOn(false);
    setEditorOpen(true);
  }

  function startEditSkill(skill: CustomSkill) {
    setEditingId(skill.id);
    setFormTitle(skill.title);
    setFormCategory(skill.category);
    setFormDesc(skill.description);
    setFormInstructions(skill.instructions);
    setFormKeywords(skill.keywords.join(", "));
    setFormAlwaysOn(skill.alwaysOn);
    setEditorOpen(true);
  }

  function handleSaveSkill(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || !formInstructions.trim()) return;
    upsertCustomSkill({
      id: editingId || slugifySkillId(formTitle),
      title: formTitle.trim(),
      category: formCategory.trim() || "Custom",
      description: formDesc.trim(),
      instructions: formInstructions.trim(),
      keywords: formKeywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
      alwaysOn: formAlwaysOn,
    });
    setCustomSkills(loadCustomSkills());
    setEditorOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="ig-skills-dialog flex max-h-[86dvh] w-[calc(100vw-1rem)] max-w-xl flex-col gap-3 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2 pe-8">
          <DialogTitle>{t("Skills")}</DialogTitle>
          <button
            type="button"
            onClick={() => {
              setActiveTab("custom");
              startNewSkill();
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
          >
            <Plus size={14} />
            {ru ? "Создать навык" : "New skill"}
          </button>
        </div>

        <DialogDescription>
          {ru
            ? "Создавайте собственные навыки с инструкциями или выбирайте готовые из каталога."
            : "Create your own custom skills with instructions or pick built-in ones from the catalog."}
        </DialogDescription>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 rounded-xl bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab("custom");
              setEditorOpen(false);
            }}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "custom"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {ru ? `Мои навыки (${customSkills.length})` : `My skills (${customSkills.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("catalog");
              setEditorOpen(false);
            }}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "catalog"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {ru ? `Каталог (${catalog.length})` : `Catalog (${catalog.length})`}
          </button>
        </div>

        {/* Custom Skill Editor */}
        {activeTab === "custom" && editorOpen ? (
          <form onSubmit={handleSaveSkill} className="grid min-h-0 gap-2.5 overflow-y-auto pr-0.5">
            {!editingId && (
              <div className="flex flex-wrap gap-1.5">
                {SKILL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.titleEn}
                    type="button"
                    onClick={() => {
                      setFormTitle(ru ? tpl.titleRu : tpl.titleEn);
                      setFormCategory(tpl.category);
                      setFormDesc(ru ? tpl.descRu : tpl.descEn);
                      setFormInstructions(ru ? tpl.instructionsRu : tpl.instructionsEn);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60"
                  >
                    <Sparkles size={11} />
                    {ru ? tpl.titleRu : tpl.titleEn}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder={ru ? "Название навыка (например, Код-ревью)" : "Skill title (e.g., Code Review)"}
                className="rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-foreground/50"
              />
              <input
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                placeholder={ru ? "Категория" : "Category"}
                className="rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-foreground/50"
              />
            </div>

            <input
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder={ru ? "Короткое описание (необязательно)" : "Short description (optional)"}
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-foreground/50"
            />

            <textarea
              required
              rows={5}
              value={formInstructions}
              onChange={(e) => setFormInstructions(e.target.value)}
              placeholder={
                ru
                  ? "Инструкция для ИИ: стиль, правила, формат ответа, ограничения..."
                  : "Instructions for AI: behavior, rules, response format, constraints..."
              }
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs leading-relaxed text-foreground outline-none focus:border-foreground/50"
            />

            <input
              value={formKeywords}
              onChange={(e) => setFormKeywords(e.target.value)}
              placeholder={ru ? "Ключевые слова через запятую" : "Keywords separated by commas"}
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-foreground/50"
            />

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={formAlwaysOn}
                onChange={(e) => setFormAlwaysOn(e.target.checked)}
                className="h-3.5 w-3.5 accent-foreground"
              />
              <span>
                {ru
                  ? "Всегда активен в чате и ассистенте (не нужно выбирать вручную)"
                  : "Always active in Chat & Assistant (no manual selection needed)"}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {ru ? "Отмена" : "Cancel"}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90"
              >
                {editingId ? (ru ? "Сохранить изменения" : "Save changes") : ru ? "Создать навык" : "Create skill"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <label className="ig-skills-search flex shrink-0 items-center gap-2 rounded-xl border border-border px-3 py-2">
              <Search size={16} aria-hidden="true" />
              <input
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                aria-label={t("Search skills")}
                placeholder={t("Search skills")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>

            {activeTab === "custom" ? (
              <div className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain">
                {filteredCustom.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-6 text-center">
                    <Sparkles className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">
                      {ru ? "У вас пока нет собственных навыков" : "No custom skills yet"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {ru
                        ? "Создайте собственный навык с правилами и промптом — его можно включать всегда или выбирать для конкретных сообщений."
                        : "Create a custom skill with your own rules — keep it always active or attach it to individual prompts."}
                    </p>
                    <button
                      type="button"
                      onClick={startNewSkill}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-xs font-semibold text-background"
                    >
                      <Plus size={14} />
                      {ru ? "Создать первый навык" : "Create first skill"}
                    </button>
                  </div>
                ) : (
                  filteredCustom.map((s) => (
                    <div
                      key={s.id}
                      className={`rounded-xl border p-3 transition-colors ${
                        s.alwaysOn || selected === s.id
                          ? "border-foreground/45 bg-foreground/[0.04]"
                          : "border-border"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <strong className="truncate text-sm text-foreground">{s.title}</strong>
                            {s.alwaysOn && (
                              <span className="rounded-full bg-foreground/12 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                                {ru ? "Всегда вкл" : "Always on"}
                              </span>
                            )}
                          </div>
                          <span className="block text-xs text-muted-foreground">
                            {s.id} · {s.category}
                          </span>
                          {s.description && (
                            <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => choose(s.id)}
                            className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                          >
                            {t(selected === s.id ? "Remove" : "Select")}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleCustomSkillAlwaysOn(s.id)}
                            className="rounded-lg border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                            title={ru ? "Переключить постоянную активность" : "Toggle always-on"}
                          >
                            {s.alwaysOn ? (ru ? "Выкл" : "Off") : ru ? "Всегда" : "Always"}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditSkill(s)}
                            aria-label={ru ? "Редактировать" : "Edit"}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCustomSkill(s.id)}
                            aria-label={ru ? "Удалить" : "Delete"}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <>
                {catalogStatus === "loading" && (
                  <p role="status" className="text-xs text-muted-foreground">
                    {t("Loading skills")}
                  </p>
                )}
                {catalogStatus === "offline" && (
                  <div role="status" className="text-xs text-muted-foreground">
                    {t("Showing bundled catalog; server availability is unknown.")}{" "}
                    <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>
                      {t("Try again")}
                    </button>
                  </div>
                )}
                <div className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain">
                  {items.length === 0 && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {t("No tools found")}
                    </p>
                  )}
                  {items.map((s) => (
                    <div key={s.id} className="rounded-xl border border-border">
                      <button
                        type="button"
                        className="ig-ux-skill flex w-full items-start gap-3 rounded-xl border border-transparent p-3 text-start"
                        aria-pressed={selected === s.id}
                        onClick={() => choose(s.id)}
                      >
                        <Layers size={18} className="mt-1 shrink-0 text-brand" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm">{s.title}</strong>
                          <span className="block break-words text-xs text-muted-foreground">
                            {s.id} · {s.category}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {s.source.startsWith("http") ? s.license : s.source + " · " + s.license}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs">{t(selected === s.id ? "Remove" : "Select")}</span>
                      </button>
                      <div className="px-3 pb-3">
                        <button
                          type="button"
                          className="text-xs text-muted-foreground underline"
                          aria-expanded={detailId === s.id}
                          onClick={() => setDetailId((id) => (id === s.id ? null : s.id))}
                        >
                          {t("Skill details")}
                        </button>
                        {detailId === s.id && (
                          <div className="mt-2">
                            {detailFailed ? (
                              <p role="status" className="text-xs">
                                {t("Skill details unavailable")}{" "}
                                <button
                                  type="button"
                                  className="underline"
                                  onClick={() => setReload((n) => n + 1)}
                                >
                                  {t("Try again")}
                                </button>
                              </p>
                            ) : detail === null ? (
                              <p role="status" className="text-xs">
                                {t("Loading skills")}
                              </p>
                            ) : (
                              <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                {detail}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
