import { useEffect, useState } from "react";
import { readApiJson } from "@/lib/api-response";
import registry from "../../../skills/registry.json";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { skillRequestLine, requestedSkillId } from "@/lib/skill-request";
import { Search, Layers } from "lucide-react";

type Props = { open: boolean; onClose: () => void; draft: string; onChange: (draft: string) => void; t: (key: string) => string };
export function SkillsCatalog({ open, onClose, draft, onChange, t }: Props) {
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState(registry.skills);
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "live" | "offline">("loading");
  const [reload, setReload] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  useEffect(() => {
    if (!open || !detailId) return;
    const controller = new AbortController();
    setDetail(null); setDetailFailed(false);
    fetch("/api/skills?id=" + encodeURIComponent(detailId), {signal:controller.signal}).then((r) => readApiJson<{ content: string }>(r)).then((data) => {
      if (!controller.signal.aborted) { if (typeof data.content !== "string") throw new Error("Invalid skill"); setDetail(data.content); }
    }).catch(() => { if (!controller.signal.aborted) setDetailFailed(true); });
    return () => controller.abort();
  }, [open, detailId, reload]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setCatalogStatus("loading");
    fetch("/api/skills", { signal: controller.signal }).then((response) => readApiJson<{ skills: typeof registry.skills }>(response)).then((data) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data.skills)) throw new Error("Invalid skills catalog");
      setCatalog(data.skills.filter((s) => s && s.id !== "project-map" && typeof s.id === "string" && /^[a-z0-9-]{1,64}$/.test(s.id) && typeof s.title === "string" && typeof s.source === "string" && typeof s.license === "string" && typeof s.category === "string" && Array.isArray(s.keywords)));
      setCatalogStatus("live");
    }).catch(() => { if (!controller.signal.aborted) { setCatalog(registry.skills); setCatalogStatus("offline"); } });
    return () => controller.abort();
  }, [open, reload]);
  const selected = requestedSkillId(draft);
  const items = catalog.filter((skill) => [skill.title, skill.id, skill.category, ...skill.keywords].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function choose(id: string) {
    const clean = draft.replace(/^\[IGseek skill: [a-z0-9-]{1,64}\][ \t\r]*\n?/gm, "").trimEnd();
    onChange(selected === id ? clean : [clean, skillRequestLine(id)].filter(Boolean).join("\n"));
    onClose();
  }
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
    <DialogContent className="ig-skills-dialog flex flex-col w-[calc(100vw-1rem)] max-w-xl max-h-[85dvh] gap-3 overflow-hidden rounded-2xl p-4">
      <DialogTitle className="pe-8">{t("Skills")}</DialogTitle>
      <DialogDescription>{t("Choose a skill to request in your next message. Selection does not confirm server execution.")}</DialogDescription>
      <label className="ig-skills-search flex shrink-0 items-center gap-2 rounded-xl border border-border px-3 py-2"><Search size={16} aria-hidden="true"/><input className="min-w-0 flex-1 bg-transparent outline-none text-sm" aria-label={t("Search skills")} placeholder={t("Search skills")} value={query} onChange={(e) => setQuery(e.target.value)}/></label>
      {catalogStatus === "loading" && <p role="status" className="text-xs text-muted-foreground">{t("Loading skills")}</p>}
      {catalogStatus === "offline" && <div role="status" className="text-xs text-muted-foreground">{t("Showing bundled catalog; server availability is unknown.")} <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>{t("Try again")}</button></div>}
      <div className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain">
        {items.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t("No tools found")}</p>}
        {items.map((s) => <div key={s.id} className="rounded-xl border border-border"><button type="button" className="ig-ux-skill flex w-full items-start gap-3 text-start rounded-xl border border-transparent p-3" aria-pressed={selected === s.id} onClick={() => choose(s.id)}>
          <Layers size={18} className="shrink-0 mt-1 text-brand" aria-hidden="true"/>
          <span className="min-w-0 flex-1"><strong className="block text-sm">{s.title}</strong><span className="block text-xs text-muted-foreground break-words">{s.id} · {s.category}</span><span className="block text-xs text-muted-foreground mt-1">{s.source.startsWith("http") ? s.license : s.source + " · " + s.license}</span></span>
          <span className="text-xs shrink-0">{t(selected === s.id ? "Remove" : "Select")}</span>
        </button><div className="px-3 pb-3"><button type="button" className="underline text-xs text-muted-foreground" aria-expanded={detailId === s.id} onClick={() => setDetailId((id) => id === s.id ? null : s.id)}>{t("Skill details")}</button>{detailId === s.id && <div className="mt-2">{detailFailed ? <p role="status" className="text-xs">{t("Skill details unavailable")} <button type="button" className="underline" onClick={() => setReload((n) => n+1)}>{t("Try again")}</button></p> : detail === null ? <p role="status" className="text-xs">{t("Loading skills")}</p> : <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">{detail}</pre>}</div>}</div></div>)}
      </div>
    </DialogContent>
  </Dialog>;
}
