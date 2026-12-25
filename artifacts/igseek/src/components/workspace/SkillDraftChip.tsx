import { X, BookOpen } from "lucide-react";
import { requestedSkillId } from "@/lib/skill-request";
export function SkillDraftChip({ draft, onChange, t }: { draft: string; onChange: (text: string) => void; t: (key: string) => string }) {
  const id = requestedSkillId(draft);
  if (!id || id === "project-map") return null;
  return <div className="ig-ux-skill-chip"><BookOpen size={13} aria-hidden="true"/><span>{t("Requested skill")}: {id}</span><button type="button" aria-label={t("Remove")} onClick={() => onChange(draft.replace(/^\[IGseek skill: [a-z0-9-]{1,64}\][ \t\r]*\n?/gm, "").trimEnd())}><X size={14}/></button></div>;
}
