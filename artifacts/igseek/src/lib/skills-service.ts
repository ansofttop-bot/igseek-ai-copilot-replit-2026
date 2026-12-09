import fs from "node:fs";
import path from "node:path";

export interface SkillEntry {
  id: string;
  title: string;
  category: string;
  source: string;
  license: string;
  keywords: string[];
  content: string;
}

let cachedCatalog: { dir: string | null; items: SkillEntry[]; byId: Map<string, SkillEntry> } | null = null;

function resolveSkillsDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "skills"),
    path.resolve(process.cwd(), "artifacts/igseek/skills"),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, "registry.json"))) return dir;
    } catch {}
  }
  return null;
}

export function loadSkillsCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const dir = resolveSkillsDir();
  if (!dir) {
    cachedCatalog = { dir: null, items: [], byId: new Map() };
    return cachedCatalog;
  }
  try {
    const raw = fs.readFileSync(path.join(dir, "registry.json"), "utf8");
    const parsed = JSON.parse(raw) as { skills?: Array<Omit<SkillEntry, "content">> };
    const items: SkillEntry[] = [];
    const byId = new Map<string, SkillEntry>();
    for (const entry of parsed?.skills || []) {
      const skillFile = path.join(dir, entry.id, "SKILL.md");
      let content = "";
      try {
        content = fs.readFileSync(skillFile, "utf8").trim();
      } catch {
        continue;
      }
      const item: SkillEntry = { ...entry, content };
      items.push(item);
      byId.set(entry.id.toLowerCase(), item);
    }
    cachedCatalog = { dir, items, byId };
    return cachedCatalog;
  } catch (err) {
    console.warn("[skills] Failed to load skills catalog:", err);
    cachedCatalog = { dir: null, items: [], byId: new Map() };
    return cachedCatalog;
  }
}

export function listSkillsSummary() {
  return loadSkillsCatalog().items.map(({ id, title, category, source, license, keywords }) => ({
    id,
    title,
    category,
    source,
    license,
    keywords,
  }));
}

export function getSkillById(id: string): SkillEntry | null {
  return loadSkillsCatalog().byId.get(String(id || "").trim().toLowerCase()) || null;
}
