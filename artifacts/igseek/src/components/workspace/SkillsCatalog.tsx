import { useState } from "react";
import registry from "../../../skills/registry.json";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { skillRequestLine, requestedSkillId } from "@/lib/skill-request";
import { Search, Layers } from "lucide-react";

type Props = { open: boolean; onClose: () => void; draft: string; onChange: (draft: string) => void; t: (key: string) => string };
export function SkillsCatalog({ open, onClose, draft, onChange, t }: Props) {
  const [query, setQuery] = useState("");
  const selected = requestedSkillId(draft);
  const items = registry.skills.filter((skill) => [skill.title, skill.id, skill.category, ...skill.keywords].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function choose(id: string) {
    const clean = draft.replace(/^\[IGseek skill: [a-z0-9-]{1,64}\]\s*\n?/gm, "").trimEnd();
    onChange(selected === id ? clean : [clean, skillRequestLine(id)].filter(Boolean).join("\n"));
    onClose();
  }
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
    <DialogContent className="max-w-xl max-h-[85dvh] overflow-y-auto rounded-xl">
      <DialogTitle className="pe-8">{t("Skills")}</DialogTitle>
      <DialogDescription>{t("Choose a skill to request in your next message. Selection does not confirm server execution.")}</DialogDescription>
      <label className="flex items-center gap-2 rounded-xl border border-border p-3"><Search size={16} aria-hidden="true"/><input className="min-w-0 flex-1 bg-transparent outline-none text-sm" aria-label={t("Search skills")} placeholder={t("Search skills")} value={query} onChange={(e) => setQuery(e.target.value)}/></label>
      <div className="grid gap-2">
        {items.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t("No tools found")}</p>}
        {items.map((s) => <button key={s.id} type="button" className="ig-ux-skill flex items-start gap-3 text-start rounded-xl border border-border p-3" aria-pressed={selected === s.id} onClick={() => choose(s.id)}>
          <Layers size={18} className="shrink-0 mt-1 text-brand" aria-hidden="true"/>
          <span className="min-w-0 flex-1"><strong className="block text-sm">{s.title}</strong><span className="block text-xs text-muted-foreground break-words">{s.id} · {s.category}</span><span className="block text-xs text-muted-foreground mt-1">{s.source.startsWith("http") ? s.license : s.source + " · " + s.license}</span></span>
          <span className="text-xs shrink-0">{t(selected === s.id ? "Remove" : "Select")}</span>
        </button>)}
      </div>
    </DialogContent>
  </Dialog>;
}
